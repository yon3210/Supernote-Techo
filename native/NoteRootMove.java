package jp.planner.nomad;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

// v1.1.0: the note folder moves from Note/Planner to Note/Techo (named labs: from
// Note/Planner-Lab-<name> to Note/Techo-Lab-<name>). Plain Java, so the PC tests run it
// on real folders (tests/java/NoteRootMoveTest.java).
//
// - A 1.0.0 install keeps using the old folder until move() renames it. A fresh install
//   (no old folder) starts with the new one and remembers that.
// - The move is one atomic rename of the whole folder: notes, handwriting, backgrounds,
//   schedule layers and added pages stay in the same files (same bytes).
// - It is refused while a create or update journal is open ("pending") and when the new
//   folder already holds a file ("conflict"): nothing is moved, merged or overwritten.
// - A journal flag is written before the rename. A move interrupted after it is finished
//   (or dropped, if the rename did not happen) on the next look-up.
// - Stored absolute paths under the old folder (work-copy ledger keys, staging names)
//   are rewritten in the same commit that records the move. Schedule metadata is keyed
//   by date, not path.
final class NoteRootMove {
    interface Store {
        Map<String, ?> all();
        // Puts (String or Boolean values) and removals in one atomic commit.
        boolean commit(Map<String, Object> put, Set<String> remove);
    }

    static final String MOVED = "noteRoot.techo";
    static final String MOVING = "noteRoot.moving";
    private static final String[] STAGE_KEYS = { "stage.", "scheduleStage." };
    private static final String[] JOURNALS = { "createPending.", "schedulePending." };

    private final Store store;
    private final String oldName, newName, workPrefix;

    NoteRootMove(Store store, String oldName, String newName, String workPrefix) {
        this.store = store;
        this.oldName = oldName;
        this.newName = newName;
        this.workPrefix = workPrefix;
    }

    private boolean flag(String key) {
        return Boolean.TRUE.equals(store.all().get(key));
    }

    private void commit(Map<String, Object> put, Set<String> remove) throws IOException {
        if (!store.commit(put, remove)) throw new IOException("preferences not saved");
    }

    // The folder name under Note/ to use now.
    String root(Path note) throws IOException {
        finish(note);
        if (flag(MOVED)) return newName;
        if (Files.notExists(note.resolve(oldName), LinkOption.NOFOLLOW_LINKS)) {
            commit(Collections.singletonMap(MOVED, true), Collections.emptySet());
            return newName;
        }
        return oldName;
    }

    // "moved", "techo" (already the new folder), "pending" or "conflict".
    String move(Path note) throws IOException {
        if (!oldName.equals(root(note))) return "techo";
        for (String key : store.all().keySet())
            for (String journal : JOURNALS)
                if (key.startsWith(journal)) return "pending";
        Path old = note.resolve(oldName), moved = note.resolve(newName);
        if (!Files.isDirectory(old, LinkOption.NOFOLLOW_LINKS)) throw new IOException("old folder is not a folder");
        if (Files.exists(moved, LinkOption.NOFOLLOW_LINKS) || Files.isSymbolicLink(moved)) {
            if (!Files.isDirectory(moved, LinkOption.NOFOLLOW_LINKS) || holdsFiles(moved)) return "conflict";
            // Only empty folders: remove them, deepest first, so the rename can run.
            List<Path> empty = new ArrayList<>();
            try (Stream<Path> walk = Files.walk(moved)) { walk.forEach(empty::add); }
            Collections.reverse(empty);
            for (Path folder : empty) Files.delete(folder);
        }
        commit(Collections.singletonMap(MOVING, true), Collections.emptySet());
        try {
            Files.move(old, moved, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException failed) {
            store.commit(Collections.emptyMap(), Collections.singleton(MOVING));
            throw failed;
        }
        finish(note);
        return "moved";
    }

    private static boolean holdsFiles(Path folder) throws IOException {
        try (Stream<Path> walk = Files.walk(folder)) {
            return walk.anyMatch(path -> !Files.isDirectory(path, LinkOption.NOFOLLOW_LINKS));
        }
    }

    // The rename is atomic and the new folder did not exist before it (move() removes an
    // empty one first), so an existing new folder means the rename happened.
    private void finish(Path note) throws IOException {
        if (!flag(MOVING)) return;
        Map<String, Object> put = new HashMap<>();
        Set<String> remove = new HashSet<>();
        remove.add(MOVING);
        if (Files.isDirectory(note.resolve(newName), LinkOption.NOFOLLOW_LINKS)) {
            rewrite(note.resolve(oldName) + "/", note.resolve(newName) + "/", put, remove);
            put.put(MOVED, true);
        }
        commit(put, remove);
    }

    private void rewrite(String from, String to, Map<String, Object> put, Set<String> remove) {
        for (Map.Entry<String, ?> item : store.all().entrySet()) {
            String name = item.getKey();
            Object value = item.getValue();
            if (name.startsWith(workPrefix + from)) {
                remove.add(name);
                put.put(workPrefix + to + name.substring(workPrefix.length() + from.length()), String.valueOf(value));
                continue;
            }
            for (String stage : STAGE_KEYS)
                if (name.startsWith(stage) && value instanceof String && ((String) value).startsWith(from))
                    put.put(name, to + ((String) value).substring(from.length()));
        }
    }
}
