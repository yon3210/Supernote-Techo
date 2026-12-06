package jp.planner.nomad;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Stream;

// v1.1.0 PC test of the Note/Planner -> Note/Techo move on real temporary folders.
// Run by tests/noteRootMove.test.cjs (javac + java). Prints "ok <case>" per case.
public final class NoteRootMoveTest {
    static final String WORK = "workFile.";

    static final class MemoryStore implements NoteRootMove.Store {
        final Map<String, Object> values = new HashMap<>();
        int failNext = 0; // commits to refuse (a full or broken preference file)
        @Override public Map<String, ?> all() { return new HashMap<>(values); }
        @Override public boolean commit(Map<String, Object> put, Set<String> remove) {
            if (failNext > 0) { failNext--; return false; }
            for (String name : remove) values.remove(name);
            values.putAll(put);
            return true;
        }
    }

    static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    static void write(Path file, String content) throws IOException {
        Files.createDirectories(file.getParent());
        Files.write(file, content.getBytes(StandardCharsets.UTF_8));
    }

    // Relative path -> SHA-256 of every file under the folder (handwriting, background,
    // schedule layer and added pages all live inside the .note bytes).
    static Map<String, String> snapshot(Path folder) throws Exception {
        Map<String, String> files = new TreeMap<>();
        if (!Files.exists(folder)) return files;
        try (Stream<Path> walk = Files.walk(folder)) {
            for (Path path : (Iterable<Path>) walk::iterator) {
                if (Files.isDirectory(path)) continue;
                MessageDigest sha = MessageDigest.getInstance("SHA-256");
                StringBuilder hex = new StringBuilder();
                for (byte b : sha.digest(Files.readAllBytes(path))) hex.append(String.format("%02x", b));
                files.put(folder.relativize(path).toString().replace('\\', '/'), hex.toString());
            }
        }
        return files;
    }

    static Path note() throws IOException {
        return Files.createTempDirectory("techo-move-").resolve("Note");
    }

    // A 1.0.0 folder: Daily, Weekly, Monthly, a work copy in the ledger and one outside it.
    static void seed(Path old) throws IOException {
        write(old.resolve("2026/12/2026-12-05.note"), "daily: handwriting + schedule layer + added page");
        write(old.resolve("2026/11/2026-W49.note"), "weekly");
        write(old.resolve("2026/12/2026-M12.note"), "monthly");
        write(old.resolve("2026/12/.planner-11111111-2222-3333-4444-555555555555.note"), "ledger work copy");
        write(old.resolve("2026/12/.planner-update-legacy.note"), "work copy outside the ledger");
    }

    static NoteRootMove normal(MemoryStore store) {
        return new NoteRootMove(store, "Planner", "Techo", WORK);
    }

    public static void main(String[] args) throws Exception {
        upgrade();
        rerunAndLaterPlannerFolder();
        freshInstall();
        conflict();
        emptyTarget();
        openJournal();
        interruptedAfterRename();
        interruptedBeforeRename();
        failedJournalCommit();
        namedLabStaysApart();
    }

    static void upgrade() throws Exception {
        Path note = note(), old = note.resolve("Planner"), techo = note.resolve("Techo");
        seed(old);
        write(note.resolve("Other/user.note"), "another user note");
        MemoryStore store = new MemoryStore();
        String metadata = "{\"version\":1,\"pages\":[]}";
        store.values.put("schedule.2026-12-05", metadata);
        store.values.put("calendar", "{\"calendars\":[]}");
        String work = old + "/2026/12/.planner-11111111-2222-3333-4444-555555555555.note";
        store.values.put(WORK + work, "{\"key\":\"2026-12-05\"}");
        store.values.put("stage.2026-12-06", old + "/2026/12/.planner-aaaaaaaa-2222-3333-4444-555555555555.note");
        store.values.put("scheduleStage.2026-12", old + "/2026/12/.planner-update-bbbbbbbb-2222-3333-4444-555555555555.note");
        Map<String, String> before = snapshot(old), other = snapshot(note.resolve("Other"));
        NoteRootMove move = normal(store);
        check("Planner".equals(move.root(note)), "1.0.0 keeps Planner until moved");
        check("moved".equals(move.move(note)), "moved");
        check("Techo".equals(move.root(note)), "Techo after the move");
        check(Files.notExists(old), "old folder gone");
        check(before.equals(snapshot(techo)), "same files, same bytes: " + snapshot(techo));
        check(before.size() == 5, "all five files counted");
        check(other.equals(snapshot(note.resolve("Other"))), "other folders untouched");
        check(metadata.equals(store.values.get("schedule.2026-12-05")), "metadata (keyed by date) unchanged");
        check(!store.values.containsKey(WORK + work), "old ledger key removed");
        check(store.values.containsKey(WORK + techo + "/2026/12/.planner-11111111-2222-3333-4444-555555555555.note"),
                "ledger key points into Techo");
        check((techo + "/2026/12/.planner-aaaaaaaa-2222-3333-4444-555555555555.note").equals(store.values.get("stage.2026-12-06")),
                "create staging name rewritten");
        check(String.valueOf(store.values.get("scheduleStage.2026-12")).startsWith(techo + "/"), "update staging name rewritten");
        check("{\"calendars\":[]}".equals(store.values.get("calendar")), "settings unchanged");
        check(!store.values.containsKey(NoteRootMove.MOVING), "journal flag cleared");
        System.out.println("ok upgrade: Planner -> Techo, 5 files identical, paths rewritten");
    }

    static void rerunAndLaterPlannerFolder() throws Exception {
        Path note = note(), techo = note.resolve("Techo");
        seed(note.resolve("Planner"));
        MemoryStore store = new MemoryStore();
        NoteRootMove move = normal(store);
        check("moved".equals(move.move(note)), "first move");
        Map<String, String> moved = snapshot(techo);
        Map<String, Object> prefs = new HashMap<>(store.values);
        check("techo".equals(move.move(note)), "second run does nothing");
        check(moved.equals(snapshot(techo)) && prefs.equals(store.values), "nothing changed by the rerun");
        // A Planner folder that appears later (a restored backup) is never moved or used.
        write(note.resolve("Planner/2026/12/2026-12-05.note"), "restored backup");
        Map<String, String> restored = snapshot(note.resolve("Planner"));
        check("techo".equals(move.move(note)) && "Techo".equals(move.root(note)), "stays on Techo");
        check(restored.equals(snapshot(note.resolve("Planner"))) && moved.equals(snapshot(techo)), "both folders untouched");
        System.out.println("ok rerun: no second move; a later Planner folder is left alone");
    }

    static void freshInstall() throws Exception {
        Path note = note();
        Files.createDirectories(note);
        MemoryStore store = new MemoryStore();
        NoteRootMove move = normal(store);
        check("Techo".equals(move.root(note)), "fresh install uses Techo");
        check(Boolean.TRUE.equals(store.values.get(NoteRootMove.MOVED)), "remembered");
        write(note.resolve("Planner/x.note"), "made later");
        check("Techo".equals(move.root(note)) && "techo".equals(move.move(note)), "still Techo");
        check(Files.exists(note.resolve("Planner/x.note")), "later Planner folder untouched");
        System.out.println("ok fresh install: Techo from the start");
    }

    static void conflict() throws Exception {
        Path note = note(), old = note.resolve("Planner"), techo = note.resolve("Techo");
        seed(old);
        write(techo.resolve("2026/12/2026-12-05.note"), "a different note already in Techo");
        Map<String, String> a = snapshot(old), b = snapshot(techo);
        MemoryStore store = new MemoryStore();
        NoteRootMove move = normal(store);
        check("conflict".equals(move.move(note)), "conflict reported");
        check(a.equals(snapshot(old)) && b.equals(snapshot(techo)), "neither folder changed");
        check("Planner".equals(move.root(note)), "keeps using Planner");
        check(!store.values.containsKey(NoteRootMove.MOVING), "no journal left");
        // A hidden file alone also counts as data.
        Path note2 = note();
        seed(note2.resolve("Planner"));
        write(note2.resolve("Techo/.hidden"), "x");
        check("conflict".equals(normal(new MemoryStore()).move(note2)), "hidden file is a conflict");
        System.out.println("ok conflict: Techo with files is never merged or overwritten");
    }

    static void emptyTarget() throws Exception {
        Path note = note(), old = note.resolve("Planner"), techo = note.resolve("Techo");
        seed(old);
        Files.createDirectories(techo.resolve("2026/12"));
        Map<String, String> before = snapshot(old);
        check("moved".equals(normal(new MemoryStore()).move(note)), "empty folders do not block");
        check(before.equals(snapshot(techo)), "same files after replacing empty folders");
        System.out.println("ok empty Techo folders: replaced by the move");
    }

    static void openJournal() throws Exception {
        for (String journal : new String[] { "schedulePending.2026-12-05", "createPending.2026-12-06" }) {
            Path note = note(), old = note.resolve("Planner");
            seed(old);
            Map<String, String> before = snapshot(old);
            MemoryStore store = new MemoryStore();
            store.values.put(journal, "{}");
            check("pending".equals(normal(store).move(note)), "postponed for " + journal);
            check(before.equals(snapshot(old)) && Files.notExists(note.resolve("Techo")), "nothing moved");
        }
        System.out.println("ok open journal: move postponed, nothing changed");
    }

    static void interruptedAfterRename() throws Exception {
        Path note = note(), old = note.resolve("Planner"), techo = note.resolve("Techo");
        seed(old);
        Map<String, String> before = snapshot(old);
        MemoryStore store = new MemoryStore();
        String work = old + "/2026/12/.planner-11111111-2222-3333-4444-555555555555.note";
        store.values.put(WORK + work, "{}");
        // Stopped between the rename and the commit that records it.
        store.values.put(NoteRootMove.MOVING, true);
        Files.move(old, techo);
        NoteRootMove move = normal(store);
        check("Techo".equals(move.root(note)), "finished on the next look-up");
        check(store.values.containsKey(WORK + techo + "/2026/12/.planner-11111111-2222-3333-4444-555555555555.note"),
                "ledger rewritten by the recovery");
        check(!store.values.containsKey(NoteRootMove.MOVING) && Boolean.TRUE.equals(store.values.get(NoteRootMove.MOVED)),
                "recorded once");
        check(before.equals(snapshot(techo)), "files intact");
        System.out.println("ok interrupted after rename: completed on restart");
    }

    static void interruptedBeforeRename() throws Exception {
        Path note = note(), old = note.resolve("Planner");
        seed(old);
        Map<String, String> before = snapshot(old);
        MemoryStore store = new MemoryStore();
        store.values.put(NoteRootMove.MOVING, true); // stopped before the rename
        NoteRootMove move = normal(store);
        check("Planner".equals(move.root(note)), "still Planner");
        check(!store.values.containsKey(NoteRootMove.MOVING), "stale journal dropped");
        check(before.equals(snapshot(old)), "files intact");
        check("moved".equals(move.move(note)) && before.equals(snapshot(note.resolve("Techo"))), "move works afterwards");
        System.out.println("ok interrupted before rename: dropped, retried later");
    }

    static void failedJournalCommit() throws Exception {
        Path note = note(), old = note.resolve("Planner");
        seed(old);
        Map<String, String> before = snapshot(old);
        MemoryStore store = new MemoryStore();
        store.failNext = 1;
        try {
            normal(store).move(note);
            throw new AssertionError("must fail");
        } catch (IOException expected) {
            // The journal could not be written: no rename.
        }
        check(before.equals(snapshot(old)) && Files.notExists(note.resolve("Techo")), "nothing moved");
        System.out.println("ok preference write failure: nothing moved");
    }

    static void namedLabStaysApart() throws Exception {
        Path note = note();
        seed(note.resolve("Planner-Lab-indextab"));
        write(note.resolve("Planner/2026/12/2026-12-05.note"), "normal build note");
        Map<String, String> normal = snapshot(note.resolve("Planner")), lab = snapshot(note.resolve("Planner-Lab-indextab"));
        NoteRootMove move = new NoteRootMove(new MemoryStore(), "Planner-Lab-indextab", "Techo-Lab-indextab", WORK);
        check("moved".equals(move.move(note)), "lab moved");
        check(lab.equals(snapshot(note.resolve("Techo-Lab-indextab"))), "lab files identical");
        check(normal.equals(snapshot(note.resolve("Planner"))) && Files.notExists(note.resolve("Techo")),
                "normal folder untouched, no Techo created");
        System.out.println("ok named lab: Techo-Lab-indextab, normal folders untouched");
    }
}
