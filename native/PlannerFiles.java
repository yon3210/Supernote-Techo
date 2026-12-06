package jp.planner.nomad;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import java.security.MessageDigest;
import android.os.Environment;
import com.facebook.react.bridge.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.UUID;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONObject;

public final class PlannerFiles extends ReactContextBaseJavaModule {
    private static final String PACKAGE = PlannerFiles.class.getPackage().getName();
    // Lab builds rewrite this package to jp.planner.planc.*; everything else is the normal build.
    // Do not compare with the normal package literal here: the lab script rewrites it.
    private static final boolean LAB = PACKAGE.equals("jp.planner.planc") || PACKAGE.startsWith("jp.planner.planc.");
    private static final boolean PRIVATE_LAB = "jp.planner.planc.privatepurge".equals(PACKAGE);
    // Plan C (Issue #4): the normal build stages backgrounds in getFilesDir and deletes them
    // only after the published note's embedded backgrounds are verified, as PRIVATE_LAB does.
    private static final boolean PRIVATE_PURGE = PRIVATE_LAB || !LAB;
    private static final boolean PURGE_BACKGROUNDS = PRIVATE_PURGE || "jp.planner.planc.purge".equals(PACKAGE);
    private static final boolean BASELINE = "jp.planner.planc.baseline".equals(PACKAGE);
    private static final boolean MANAGED_PROBE = "jp.planner.planc.managed".equals(PACKAGE);
    private static final boolean TEMPORARY_BACKGROUNDS =
            PURGE_BACKGROUNDS || "jp.planner.planc".equals(PACKAGE);
    // Issue #13: a feature lab ("jp.planner.lab.<name>", built by prepare-plan-c-lab.cjs)
    // works like the normal build but keeps its notes, source icons and private
    // backgrounds under its own name, apart from Note/Planner and the normal build.
    private static final String NAMED_LAB_PREFIX = "jp.planner.lab.";
    private static final boolean NAMED_LAB = PACKAGE.startsWith(NAMED_LAB_PREFIX);
    private static final boolean ISOLATED = LAB || NAMED_LAB;
    private static final String LAB_ROOT =
            NAMED_LAB ? "Planner-Lab-" + PACKAGE.substring(NAMED_LAB_PREFIX.length()) :
            !LAB ? "planner-backgrounds" :
            PRIVATE_PURGE ? "Planner-PlanC-Private" :
            MANAGED_PROBE ? "Planner-PlanC-Managed" :
            BASELINE ? "Planner-PlanC-Baseline" :
            PURGE_BACKGROUNDS ? "Planner-PlanC-Purge" : "Planner-PlanC-Lab";
    // v1.1.0: the note folder is Note/Techo (named labs: Note/Techo-Lab-<name>). A
    // 1.0.0 install keeps using Note/Planner until moveNoteRoot renames the folder;
    // a fresh install starts with Techo. Plan C labs keep their own LAB_ROOT.
    private static final String OLD_NOTE_ROOT =
            NAMED_LAB ? "Planner-Lab-" + PACKAGE.substring(NAMED_LAB_PREFIX.length()) : "Planner";
    private static final String NEW_NOTE_ROOT =
            NAMED_LAB ? "Techo-Lab-" + PACKAGE.substring(NAMED_LAB_PREFIX.length()) : "Techo";
    private final ReactApplicationContext context;
    private final SharedPreferences cache;
    private final NoteRootMove rootMove;
    private String interruptedProbeKey;

    PlannerFiles(ReactApplicationContext context) {
        super(context);
        this.context = context;
        cache = context.getSharedPreferences(PACKAGE + ".v1", Context.MODE_PRIVATE);
        rootMove = new NoteRootMove(new NoteRootMove.Store() {
            @Override public Map<String, ?> all() { return cache.getAll(); }
            @Override public boolean commit(Map<String, Object> put, Set<String> remove) {
                SharedPreferences.Editor edit = cache.edit();
                for (String name : remove) edit.remove(name);
                for (Map.Entry<String, Object> item : put.entrySet()) {
                    if (item.getValue() instanceof Boolean) edit.putBoolean(item.getKey(), (Boolean) item.getValue());
                    else edit.putString(item.getKey(), String.valueOf(item.getValue()));
                }
                return edit.commit();
            }
        }, OLD_NOTE_ROOT, NEW_NOTE_ROOT, WORK);
    }
    @Override public String getName() { return "NomadPlannerFiles"; }
    @Override public Map<String, Object> getConstants() {
        Map<String, Object> constants = new java.util.HashMap<>();
        constants.put("temporaryBackgrounds", TEMPORARY_BACKGROUNDS);
        constants.put("purgeBackgrounds", PURGE_BACKGROUNDS);
        return constants;
    }

    @ReactMethod public void readICS(String source, Promise promise) {
        try {
            promise.resolve(readCalendar(openSelectedFile(source, ".ics")));
        } catch (Exception e) { promise.reject("READ", "ICSを読み込めません（UTF-8、8 MBまで）"); }
    }

    @ReactMethod public void readSubscriptionText(String source, Promise promise) {
        try {
            byte[] content = readBytes(openSelectedFile(source, ".txt"), 16 * 1024);
            promise.resolve(StandardCharsets.UTF_8.newDecoder()
                    .decode(java.nio.ByteBuffer.wrap(content)).toString());
        } catch (Exception e) {
            promise.reject("TEXT_READ", "テキストを読み込めません（UTF-8、16 KBまで）");
        }
    }

    private InputStream openSelectedFile(String source, String suffix) throws IOException {
        Uri uri = Uri.parse(source);
        if ("content".equals(uri.getScheme())) return context.getContentResolver().openInputStream(uri);
        String path = "file".equals(uri.getScheme()) ? uri.getPath() : source;
        if (path == null || !new File(path).isAbsolute() || !path.toLowerCase(java.util.Locale.ROOT).endsWith(suffix))
            throw new IOException();
        return new FileInputStream(path);
    }

    private String readCalendar(InputStream stream) throws IOException {
        return new String(readBytes(stream, 8 * 1024 * 1024), StandardCharsets.UTF_8);
    }

    private byte[] readBytes(InputStream stream, int limit) throws IOException {
        if (stream == null) throw new IOException();
        try (InputStream in = stream; ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[8192];
            int n;
            while ((n = in.read(chunk)) != -1) {
                if (buffer.size() + n > limit) throw new IOException();
                buffer.write(chunk, 0, n);
            }
            return buffer.toByteArray();
        }
    }

    @ReactMethod public void networkAvailable(Promise promise) {
        try {
            android.net.ConnectivityManager connectivity =
                    (android.net.ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            promise.resolve(connectivity == null ? null : connectivity.getActiveNetwork() != null);
        } catch (SecurityException ignored) {
            // The plugin runs in the host process, which controls this permission.
            promise.resolve(null);
        }
    }

    @ReactMethod public void readSubscription(String source, Promise promise) {
        new Thread(() -> {
            javax.net.ssl.HttpsURLConnection connection = null;
            String stage = "ICS_URL";
            try {
                java.net.URL url = new java.net.URL(source);
                if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null ||
                        url.getHost().isEmpty()) throw new IOException();
                stage = "ICS_CONNECT";
                connection = (javax.net.ssl.HttpsURLConnection) url.openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(10000);
                connection.connect();
                stage = "ICS_HTTP";
                int response = connection.getResponseCode();
                if (response != 200) {
                    promise.reject(response >= 100 && response <= 599 ? "ICS_HTTP_" + response : stage,
                            "購読先が正常な応答を返しませんでした");
                    return;
                }
                stage = "ICS_BODY";
                promise.resolve(readCalendar(connection.getInputStream()));
            } catch (Exception e) {
                for (Throwable cause = e; cause != null; cause = cause.getCause()) {
                    if (cause instanceof java.net.UnknownHostException) { stage = "ICS_DNS"; break; }
                    if (cause instanceof javax.net.ssl.SSLException || cause instanceof java.security.cert.CertificateException) {
                        stage = "ICS_TLS"; break;
                    }
                    if (cause instanceof java.net.SocketTimeoutException) { stage = "ICS_TIMEOUT"; break; }
                    if (cause instanceof java.net.ConnectException) { stage = "ICS_CONNECT_ERROR"; break; }
                    if (cause instanceof java.net.NoRouteToHostException) { stage = "ICS_ROUTE"; break; }
                    if (cause instanceof ClassCastException) { stage = "ICS_BRIDGE"; break; }
                    if ("android.os.NetworkOnMainThreadException".equals(cause.getClass().getName())) { stage = "ICS_NETWORK_POLICY"; break; }
                    if (cause instanceof SecurityException) { stage = "ICS_PERMISSION"; break; }
                }
                promise.reject(stage, "購読先からICSを取得できません");
            } finally {
                if (connection != null) connection.disconnect();
            }
        }, "planner-subscription").start();
    }
    @ReactMethod public void fitMonthTitles(ReadableArray titles, int width, int size, Promise p) {
        try {
            android.text.TextPaint paint = new android.text.TextPaint(Paint.ANTI_ALIAS_FLAG);
            paint.setTextSize(size);
            WritableArray result=Arguments.createArray();
            for(int i=0;i<titles.size();i++)
                result.pushString(android.text.TextUtils.ellipsize(titles.getString(i),paint,width,android.text.TextUtils.TruncateAt.END).toString());
            p.resolve(result);
        } catch(Exception e) { p.reject("LAYOUT","件名を配置できません"); }
    }
    @ReactMethod public void load(Promise p) { p.resolve(cache.getString("calendar", null)); }
    @ReactMethod public void save(String json, Promise p) {
        if (cache.edit().putString("calendar", json).commit()) p.resolve(true);
        else p.reject("SAVE", "取得データを保存できません");
    }

    // The public icon cache contains only the approved artwork. Positions are stored in the note.
    @ReactMethod public synchronized void paperIcon(String id, String encoded, Promise p) {
        try {
            if (!id.matches("B1|P2|H1|M1|L1|R(?:[1-9]|10|11)") || encoded.length() > 2048)
                throw new IOException();
            byte[] bytes = android.util.Base64.decode(encoded, android.util.Base64.DEFAULT);
            Path storage = Environment.getExternalStorageDirectory().toPath();
            Path folder = (ISOLATED
                    ? storage.resolve("Note").resolve(LAB ? LAB_ROOT : noteRoot(storage.resolve("Note")))
                    : storage.resolve("MyStyle")).resolve(".planner-source-icons");
            Files.createDirectories(folder);
            Path path = folder.resolve(id + ".png");
            if (!Files.exists(path)) Files.write(path, bytes, StandardOpenOption.CREATE_NEW);
            if (!java.util.Arrays.equals(bytes, Files.readAllBytes(path))) throw new IOException();
            p.resolve(path.toString());
        } catch (Exception e) { p.reject("ICON", "取得元アイコンを準備できません"); }
    }

    // Only the static grid and hourly rules are passed here, never calendar content.
    @ReactMethod public synchronized void paperTemplate(ReadableArray lines, ReadableMap header, Promise p) {
        if (TEMPORARY_BACKGROUNDS) {
            p.reject("TEMPLATE", "作業ノートを指定してください");
            return;
        }
        Path folder = Environment.getExternalStorageDirectory().toPath().resolve("MyStyle");
        if (MANAGED_PROBE) { p.reject("TEMPLATE", "管理領域を指定してください"); return; }
        renderTemplate(lines, header, BASELINE ? folder.resolve(LAB_ROOT) : folder, p);
    }

    // The probe uses only a copy of the earlier synthetic fixture to test insert
    // independently when the SDK rejects the candidate during create.
    @ReactMethod public synchronized void managedProbeFixture(String key, String stage, Promise p) {
        try {
            if (!MANAGED_PROBE || !stage.equals(cache.getString("stage." + key, null))) throw new IOException();
            Path fixture = Environment.getExternalStorageDirectory().toPath().resolve("Note")
                    .resolve("Planner-PlanC-Lab").resolve("2026/12/2026-12-04.note");
            Files.copy(fixture, staging(key, stage));
            p.resolve(true);
        } catch (Exception e) { p.reject("PROBE_COPY", "隔離試験ノートをコピーできません"); }
    }

    private Path managedProbeFolder(String key, String stage, boolean external) throws IOException {
        if (!MANAGED_PROBE || !stage.equals(cache.getString("stage." + key, null))) throw new IOException();
        File parent = external ? context.getExternalFilesDir(null) : context.getCacheDir();
        if (parent == null) throw new IOException();
        return parent.toPath().resolve("planner-managed-probe")
                .resolve(staging(key, stage).getFileName().toString());
    }

    @ReactMethod public synchronized void managedProbePng(String key, String stage, boolean external,
            ReadableArray lines, ReadableMap header, Promise p) {
        try {
            renderTemplate(lines, header, managedProbeFolder(key, stage, external), p);
        } catch (Exception e) { p.reject("PROBE_STORAGE", "アプリ管理領域を準備できません"); }
    }

    @ReactMethod public synchronized void managedProbeDelete(String key, String stage, boolean external,
            String path, int publishedPages, Promise p) {
        try {
            Path png = Paths.get(path);
            Path folder = managedProbeFolder(key, stage, external);
            String name = png.getFileName().toString();
            if (!folder.equals(png.getParent()) || !name.matches("Planner-Daily-[0-9a-f]{64}[.]png")
                    || !matchesBackground(png, name)) throw new IOException();
            if (publishedPages > 0) {
                String metadata = cache.getString(metadataKey(key), null);
                if (metadata == null || present(staging(key, stage)) || !present(target(key))
                        || !EmbeddedBackgrounds.hashes(target(key), publishedPages).contains(noteDigest(png)))
                    throw new IOException();
            } else {
                // Delete only a purpose-built capability probe that was never passed to the SDK.
                if (present(staging(key, stage)) || present(target(key))) throw new IOException();
            }
            Files.delete(png);
            if (Files.exists(png, LinkOption.NOFOLLOW_LINKS)) throw new IOException();
            p.resolve(true);
        } catch (Exception e) { p.reject("PROBE_DELETE", e.getClass().getSimpleName()); }
    }

    @ReactMethod public synchronized void stageBackground(
            String key, String stage, ReadableArray lines, ReadableMap header, Promise p) {
        try {
            if (!stage.equals(cache.getString("stage." + key, null))) throw new IOException();
            Path folder = backgroundFolder(key, stage, "active");
            Files.createDirectories(folder);
            Path owner = folder.resolveSibling("note-key.txt");
            byte[] expected = key.getBytes(StandardCharsets.UTF_8);
            try {
                Files.write(owner, expected, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
            } catch (FileAlreadyExistsException e) {
                if (!Files.isRegularFile(owner, LinkOption.NOFOLLOW_LINKS)
                        || !java.util.Arrays.equals(Files.readAllBytes(owner), expected)) throw new IOException();
            }
            renderTemplate(lines, header, folder, key, p);
        } catch (Exception e) { p.reject("TEMPLATE", "背景の作業領域を確認できません"); }
    }

    private Path backgroundFolder(String key, String stage, String area) throws IOException {
        if (!TEMPORARY_BACKGROUNDS) throw new IOException();
        Path note = staging(key, stage);
        Path folder = PRIVATE_PURGE ? context.getFilesDir().toPath().resolve(LAB_ROOT) :
                Environment.getExternalStorageDirectory().toPath().resolve("Note").resolve(LAB_ROOT);
        for (String part : new String[] { ".backgrounds", note.getFileName().toString(), area }) {
            if (Files.isSymbolicLink(folder)) throw new IOException();
            folder = folder.resolve(part);
        }
        if (Files.isSymbolicLink(folder)) throw new IOException();
        return folder;
    }

    @ReactMethod public synchronized void moveBackgrounds(
            String key, String stage, boolean restore, Promise p) {
        try {
            Path from = backgroundFolder(key, stage, restore ? "retained" : "active");
            Path to = backgroundFolder(key, stage, restore ? "active" : "retained");
            if (!stage.equals(cache.getString("stage." + key, null))) throw new IOException();
            if (!restore && (!present(target(key)) || present(staging(key, stage))
                    || cache.getString(metadataKey(key), null) == null)) throw new IOException();
            if (!Files.exists(from)) { p.resolve(true); return; }
            Path owner = from.resolveSibling("note-key.txt");
            if (!Files.isRegularFile(owner, LinkOption.NOFOLLOW_LINKS) ||
                    !key.equals(new String(Files.readAllBytes(owner), StandardCharsets.UTF_8))) throw new IOException();
            Files.createDirectories(to);
            try (DirectoryStream<Path> paths = Files.newDirectoryStream(from, "*.png")) {
                for (Path source : paths) {
                    String name = source.getFileName().toString();
                    if (!name.matches("Planner-(Daily|Weekly|Monthly)-[0-9a-f]{64}[.]png")
                            || !matchesBackground(source, name)) throw new IOException();
                    Path destination = to.resolve(name);
                    Files.move(source, destination);
                    if (!matchesBackground(destination, name)) throw new IOException();
                }
            }
            p.resolve(true);
        } catch (Exception e) { p.reject("TEMPLATE_MOVE", "背景PNGを保全しました。作業領域を確認してください"); }
    }

    private boolean matchesBackground(Path path, String name) throws Exception {
        return Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)
                && name.endsWith("-" + noteDigest(path) + ".png");
    }

    @ReactMethod public synchronized void purgeVerifiedBackgrounds(
            String key, String stage, int pageCount, Promise p) {
        String check = "transaction";
        try {
            if (!PURGE_BACKGROUNDS || !stage.equals(cache.getString("stage." + key, null)))
                throw new IOException();
            Path note = target(key);
            String metadata = cache.getString(metadataKey(key), null);
            if (!present(note) || present(staging(key, stage)) || metadata == null ||
                    new JSONObject(metadata).getJSONArray("pages").length() != pageCount)
                throw new IOException();
            check = "ownership";
            Path retained = backgroundFolder(key, stage, "retained");
            Path owner = retained.resolveSibling("note-key.txt");
            if (!Files.isRegularFile(owner, LinkOption.NOFOLLOW_LINKS) ||
                    !key.equals(new String(Files.readAllBytes(owner), StandardCharsets.UTF_8)))
                throw new IOException();
            check = "active";
            try (DirectoryStream<Path> active = Files.newDirectoryStream(
                    backgroundFolder(key, stage, "active"))) {
                if (active.iterator().hasNext()) throw new IOException();
            }
            List<Path> files = new ArrayList<>();
            Set<String> expected = new HashSet<>();
            check = "retained";
            try (DirectoryStream<Path> paths = Files.newDirectoryStream(retained)) {
                for (Path path : paths) {
                    String name = path.getFileName().toString();
                    if (!name.matches("Planner-(Daily|Weekly|Monthly)-[0-9a-f]{64}[.]png") ||
                            !matchesBackground(path, name)) throw new IOException();
                    files.add(path);
                    expected.add(name.substring(name.length() - 68, name.length() - 4));
                }
            }
            check = "embedded";
            if (expected.isEmpty() || !EmbeddedBackgrounds.hashes(note, pageCount).equals(expected))
                throw new IOException();
            // An interrupted purge may leave verified PNGs. Never sweep previous transactions.
            check = "delete";
            pauseInterruptedProbe(key, "before-purge");
            long removedBytes = 0;
            for (Path path : files) {
                removedBytes += Files.size(path);
                if (PRIVATE_PURGE) Files.delete(path);
                else android.system.Os.remove(path.toString());
                pauseInterruptedProbe(key, "during-purge");
            }
            try (DirectoryStream<Path> remaining = Files.newDirectoryStream(retained)) {
                if (remaining.iterator().hasNext()) throw new IOException();
            }
            android.util.Log.i("PlanCBenchmark",
                    "{\"mode\":\"" + PACKAGE + "\",\"purgeRemovedCount\":" + files.size() +
                            ",\"purgeRemovedBytes\":" + removedBytes + ",\"pngRemaining\":0}");
            p.resolve(true);
        } catch (Exception e) {
            if (ISOLATED) android.util.Log.i("PlanCBenchmark",
                    "{\"mode\":\"" + PACKAGE + "\",\"purgeBlocked\":\"" + check + "\""
                    + (e instanceof android.system.ErrnoException
                            ? ",\"errno\":" + ((android.system.ErrnoException) e).errno : "")
                    + "}");
            p.reject("TEMPLATE_PURGE", "照合できなかった背景PNGは処理対象の領域に残ります");
        }
    }

    private void renderTemplate(ReadableArray lines, ReadableMap header, Path folder, Promise p) {
        renderTemplate(lines, header, folder, null, p);
    }

    private void renderTemplate(ReadableArray lines, ReadableMap header, Path folder, String key, Promise p) {
        Bitmap bitmap = null;
        Path temp = null;
        long start = android.os.SystemClock.elapsedRealtime();
        try {
            bitmap = Bitmap.createBitmap(1404, 1872, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bitmap);
            canvas.drawColor(Color.WHITE);
            Paint pen = new Paint();
            boolean monthly = header.hasKey("captions");
            if (header.hasKey("shades")) {
                int gray = 216;
                pen.setColor(Color.rgb(gray, gray, gray));
                ReadableArray shades = header.getArray("shades");
                for (int i=0; i<shades.size(); i++) {
                    ReadableArray rect=shades.getArray(i);
                    canvas.drawRect(rect.getInt(0),rect.getInt(1),rect.getInt(2),rect.getInt(3),pen);
                }
            }
            for (int i = 0; i < lines.size(); i++) {
                ReadableArray line = lines.getArray(i);
                int gray = line.getInt(4);
                pen.setColor(Color.rgb(gray, gray, gray));
                pen.setStrokeWidth(line.getInt(5));
                canvas.drawLine(line.getInt(0), line.getInt(1), line.getInt(2), line.getInt(3), pen);
            }
            if (monthly) {
                ReadableArray captions=header.getArray("captions");
                pen.setAntiAlias(true);
                for(int i=0; i<captions.size(); i++) {
                    ReadableArray t=captions.getArray(i);
                    int gray=t.getInt(4);
                    pen.setColor(Color.rgb(gray,gray,gray));
                    pen.setTypeface(t.getBoolean(5)?android.graphics.Typeface.SERIF:android.graphics.Typeface.DEFAULT);
                    pen.setTextSize(t.getInt(3));
                    pen.setTextAlign(t.getBoolean(6) ? Paint.Align.RIGHT : Paint.Align.LEFT);
                    canvas.drawText(t.getString(0),t.getInt(1),t.getInt(2),pen);
                }
            } else {
                drawHeader(canvas, header);
                if (header.hasKey("solarIcons")) drawSolarIcons(canvas, header.getArray("solarIcons"));
                if (header.hasKey("axisCaptions")) {
                    ReadableArray labels = header.getArray("axisCaptions");
                    pen.setAntiAlias(true);
                    pen.setColor(Color.BLACK);
                    pen.setTextAlign(Paint.Align.LEFT);
                    for (int i = 0; i < labels.size(); i++) {
                        ReadableArray label = labels.getArray(i);
                        pen.setTextSize(label.getInt(3));
                        canvas.drawText(label.getString(0), label.getInt(1), label.getInt(2), pen);
                    }
                }
            }
            ByteArrayOutputStream png = new ByteArrayOutputStream();
            long painted = android.os.SystemClock.elapsedRealtime();
            if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, png)) throw new IOException();
            byte[] bytes = png.toByteArray();
            long compressed = android.os.SystemClock.elapsedRealtime();
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            StringBuilder id = new StringBuilder();
            for (byte b : sha.digest(bytes)) id.append(String.format(java.util.Locale.ROOT, "%02x", b));
            long hashed = android.os.SystemClock.elapsedRealtime();
            Files.createDirectories(folder);
            Path path = folder.resolve((header.hasKey("weekly") ? "Planner-Weekly-" : monthly ? "Planner-Monthly-" : "Planner-Daily-") + id + ".png");
            if (Files.exists(path)) {
                if (Files.size(path) != bytes.length ||
                        !java.util.Arrays.equals(bytes, Files.readAllBytes(path))) throw new IOException();
            } else {
                temp = Files.createTempFile(folder, ".planner-template-", ".tmp");
                if ("during-png-write".equals(interruptedProbePhase(key)) && key.equals(interruptedProbeKey)) {
                    Files.write(temp, java.util.Arrays.copyOf(bytes, bytes.length / 2));
                    pauseInterruptedProbe(key, "during-png-write");
                }
                Files.write(temp, bytes);
                Files.move(temp, path);
            }
            if (ISOLATED) android.util.Log.i("PlanCBenchmark",
                    "{\"mode\":\"" + PACKAGE + "\",\"paintMs\":" + (painted - start)
                    + ",\"compressMs\":" + (compressed - painted) + ",\"hashMs\":" + (hashed - compressed)
                    + ",\"writeMs\":" + (android.os.SystemClock.elapsedRealtime() - hashed) + "}");
            p.resolve(path.toString());
        } catch (Exception e) { p.reject("TEMPLATE", "紙面背景を準備できません"); }
        finally {
            if (bitmap != null) bitmap.recycle();
            if (temp != null) try { Files.deleteIfExists(temp); } catch (IOException ignored) {}
        }
    }

    private void drawSolarIcons(Canvas canvas, ReadableArray icons) {
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStrokeWidth(2);
        paint.setStrokeCap(Paint.Cap.ROUND);
        for (int i = 0; i < icons.size(); i++) {
            ReadableArray icon = icons.getArray(i);
            float x = icon.getInt(0), y = icon.getInt(1);
            canvas.save();
            canvas.translate(x - 16, y - 20.5f);
            canvas.scale(0.5f, 0.5f);
            paint.setStrokeWidth(3);
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(icon.getBoolean(2) ? 0xff888888 : Color.WHITE);
            canvas.drawArc(17, 26, 47, 56, 180, 180, true, paint);
            paint.setColor(0xff888888);
            paint.setStyle(Paint.Style.STROKE);
            canvas.drawArc(17, 26, 47, 56, 180, 180, false, paint);
            canvas.drawLine(5, 41, 59, 41, paint);
            canvas.drawLine(13, 47, 51, 47, paint);
            // Five equal rays, centered on the same point as the semicircle.
            for (int degrees = 30; degrees <= 150; degrees += 30) {
                double angle = Math.toRadians(degrees);
                float dx = (float) Math.cos(angle), dy = (float) Math.sin(angle);
                canvas.drawLine(32 + dx * 20, 41 - dy * 20,
                                32 + dx * 26, 41 - dy * 26, paint);
            }
            canvas.restore();
        }
    }

    // 1404 × 1872 portrait background, with a fixed baseline for both day widths.
    private void drawHeader(Canvas canvas, ReadableMap header) {
        Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
        text.setColor(0xffaaaaaa);
        canvas.drawLine(322, 141, 322, 313, text);

        text.setColor(Color.BLACK);
        text.setTypeface(android.graphics.Typeface.SERIF);
        text.setTextSize(28);
        final float dateLeft = 41;
        canvas.drawText(header.getString("year") + " " + header.getString("englishMonth"), dateLeft, 158, text);

        String month = header.getString("month") + " /";
        String day = header.getString("day");
        String weekday = header.getString("weekday");
        text.setTypeface(android.graphics.Typeface.DEFAULT);
        text.setTextSize(29);
        float weekdayWidth = text.measureText(weekday);
        text.setTypeface(android.graphics.Typeface.SERIF);
        float daySize = 106;
        float monthWidth, dayWidth;
        while (true) {
            text.setTextSize(daySize * 0.52f);
            monthWidth = text.measureText(month);
            text.setTextSize(daySize);
            dayWidth = text.measureText(day);
            float twoDigitWidth = Math.max(dayWidth, text.measureText("88"));
            if (dateLeft + monthWidth + twoDigitWidth + weekdayWidth + 20 <= 316 || daySize <= 72) break;
            daySize--;
        }
        // Keep the date aligned when the day changes from one digit to two.
        text.setTextSize(daySize * 0.52f);
        canvas.drawText(month, dateLeft, 264, text);
        text.setTextSize(daySize);
        canvas.drawText(day, dateLeft + monthWidth + 9, 264, text);

        text.setTypeface(android.graphics.Typeface.DEFAULT);
        text.setTextSize(29);
        canvas.drawText(weekday, dateLeft + monthWidth + dayWidth + 20, 260, text);
        text.setTextSize(24);
        text.setColor(0xff666666);
        canvas.drawText(header.getString("dayProgress") + "　" + header.getString("daysRemaining"), dateLeft, 308, text);
        final float calendarLeft = 366;
        String holiday = header.getString("holiday");
        if (!holiday.isEmpty()) canvas.drawText(holiday, calendarLeft, 333, text);
        if (header.isNull("calendar")) {
            canvas.drawText("暦情報の対応年外", calendarLeft, 196, text);
            return;
        }

        ReadableMap almanac = header.getMap("calendar");
        String age = "月齢 " + almanac.getString("age");
        int radius = 24, y = 187;
        float x = calendarLeft + radius;
        text.setColor(Color.BLACK);
        canvas.drawCircle(x, y, radius, text);
        double angle = Math.toRadians(almanac.getDouble("angle"));
        text.setColor(Color.WHITE);
        for (int dy = -radius + 2; dy < radius - 1; dy++) {
            double half = Math.sqrt((radius - 1) * (radius - 1) - dy * dy);
            float edge = (float) (half * Math.cos(angle));
            if (Math.sin(angle) >= 0) canvas.drawLine(x + edge, y + dy, x + (float) half, y + dy, text);
            else canvas.drawLine(x - (float) half, y + dy, x - edge, y + dy, text);
        }
        text.setColor(Color.BLACK);
        canvas.drawText(age, x + radius + 10, 195, text);
        text.setColor(0xff666666);
        canvas.drawText(almanac.getString("lunar").replaceFirst("^旧", "旧暦 "), calendarLeft, 262, text);
        String season = almanac.getString("season").replace("・", "　");
        String seasonalLine = almanac.getString("rokuyo") + "　" + season;
        if (text.measureText(seasonalLine) > 248)
            text.setTextSize(24 * 248 / text.measureText(seasonalLine));
        canvas.drawText(seasonalLine, calendarLeft, 307, text);
    }

    private Path target(String day) throws IOException {
        Path root = Environment.getExternalStorageDirectory().toPath().resolve("Note");
        if (!Files.isDirectory(root) || !Files.isReadable(root)) throw new IOException();
        String notes = LAB ? LAB_ROOT : noteRoot(root);
        if (day.matches("[0-9]{4}-[0-9]{2}:[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])"))
            return root.resolve(notes).resolve(day.substring(0,4)).resolve(day.substring(5,7)).resolve(day.substring(8)+".note");
        if (ISOLATED) {
            Path lab = root.resolve(notes);
            if (day.matches("[0-9]{4}-M(0[1-9]|1[0-2])"))
                return lab.resolve(day.substring(0,4)).resolve(day.substring(6)).resolve(day+".note");
            if (day.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}"))
                return lab.resolve(day.substring(0,4)).resolve(day.substring(5,7)).resolve(day+".note");
            throw new IOException();
        }
        if ("Weekly-Review-024".equals(day) || "Weekly-Layout-026".equals(day) || "Weekly-Layout-027".equals(day) || "Weekly-Layout-028".equals(day) || "Weekly-Layout-029".equals(day) || "Weekly-Layout-030".equals(day)) return root.resolve("Planner-Test").resolve(day+".note");
        if ("Monthly-Overflow-023".equals(day) || day.matches("Monthly-022-(2026-(11|12)|2027-02)"))
            return root.resolve("Planner-Test").resolve(day+".note");
        if ("band-test-015".equals(day)) return root.resolve("Planner-Test").resolve("Band-Test-015.note");
        if (day.matches("[0-9]{4}-M(0[1-9]|1[0-2])"))
            return root.resolve(notes).resolve(day.substring(0,4)).resolve(day.substring(6)).resolve(day+".note");
        if (!day.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw new IOException();
        return root.resolve(notes).resolve(day.substring(0,4)).resolve(day.substring(5,7)).resolve(day+".note");
    }

    // v1.1.0: the note folder (Note/Planner until moved, then Note/Techo); see NoteRootMove.
    private String noteRoot(Path note) throws IOException { return rootMove.root(note); }

    // Renames Note/Planner to Note/Techo once. Answers "moved", "techo" (already Techo),
    // "pending" (an update or creation journal is open: retried later) or "conflict"
    // (Note/Techo already holds files: nothing is moved or overwritten).
    @ReactMethod public synchronized void moveNoteRoot(Promise p) {
        try {
            if (LAB) { p.resolve("techo"); return; }
            Path note = Environment.getExternalStorageDirectory().toPath().resolve("Note");
            if (!Files.isDirectory(note) || !Files.isReadable(note)) throw new IOException();
            p.resolve(rootMove.move(note));
        } catch (Exception e) { p.reject("ROOT", "保存先をNote/Techoへ移行できません"); }
    }

    // The folder shown in the settings ("Note/Techo" once moved).
    @ReactMethod public synchronized void noteRootName(Promise p) {
        try {
            Path note = Environment.getExternalStorageDirectory().toPath().resolve("Note");
            p.resolve("Note/" + (LAB ? LAB_ROOT : noteRoot(note)));
        } catch (Exception e) { p.reject("ROOT", "保存先を確認できません"); }
    }
    private boolean present(Path path) throws IOException {
        try {
            if (!Files.readAttributes(path, BasicFileAttributes.class).isRegularFile()) throw new IOException();
            return true;
        } catch (NoSuchFileException absent) { return false; }
    }
    @ReactMethod public synchronized void inspect(String day, Promise p) {
        try {
            if (TEMPORARY_BACKGROUNDS) recoverCreatedNote(day);
            Path path = target(day);
            WritableMap answer = Arguments.createMap();
            answer.putString("path", path.toString());
            boolean exists = present(path);
            if (exists && Files.size(path) == 0) throw new IOException("empty note");
            answer.putBoolean("exists", exists);
            String previous = cache.getString("stage."+day, null);
            answer.putBoolean("interrupted", previous != null && present(staging(day, previous)));
            p.resolve(answer);
        } catch (Exception e) { p.reject("CHECK", "ノートの保存先を確認できません"); }
    }
    @ReactMethod public synchronized void begin(String day, Promise p) {
        try {
            sweepWork();
            Path path = target(day);
            Files.createDirectories(path.getParent());
            Path stage = path.resolveSibling(".planner-"+UUID.randomUUID()+".note");
            String name = stage.toString();
            if (!cache.edit().putString("stage."+day,name).commit()) throw new IOException();
            registerWork(day, stage);
            p.resolve(name);
        } catch (Exception e) { p.reject("BEGIN", "月フォルダを作成できません"); }
    }
    private Path staging(String day, String name) throws IOException {
        Path file = Paths.get(name);
        if (!file.getParent().equals(target(day).getParent()) ||
            !file.getFileName().toString().matches("\\.planner-[a-f0-9-]{36}\\.note")) throw new IOException();
        return file;
    }
    private String hexDigest(MessageDigest digest) {
        StringBuilder out = new StringBuilder();
        for (byte value : digest.digest()) out.append(String.format(java.util.Locale.ROOT, "%02x", value));
        return out.toString();
    }

    private String noteDigest(Path path) throws Exception {
        MessageDigest hash = MessageDigest.getInstance("SHA-256");
        try (InputStream input = Files.newInputStream(path)) {
            byte[] block = new byte[65536];
            for (int bytes; (bytes = input.read(block)) != -1;) hash.update(block, 0, bytes);
        }
        return hexDigest(hash);
    }

    private Path updateStage(String key, String name) throws IOException {
        Path note = target(key);
        Path stage = Paths.get(name);
        if (!note.getParent().equals(stage.getParent()) ||
                !stage.getFileName().toString().matches("[.]planner-update-[a-f0-9-]{36}[.]note"))
            throw new IOException();
        return stage;
    }

    private String metadataKey(String key) throws IOException {
        target(key);
        return "schedule." + key;
    }

    // Issue #7: ledger of the work copies this plugin created (".planner-*.note" and
    // ".planner-update-*.note"). Only listed files are ever deleted, never while an
    // operation of this process uses them or a recovery journal names them. An entry
    // stays until a sweep after WORK_GRACE_MS finds its file gone, because the note
    // app was seen to write a work copy again after a failed SDK call.
    private static final String WORK = "workFile.";
    private static final long WORK_GRACE_MS = 60000;
    private final Set<String> activeWork = new HashSet<>();

    private void registerWork(String key, Path file) throws Exception {
        JSONObject entry = new JSONObject().put("key", key).put("since", System.currentTimeMillis())
                .put("discarded", 0L).put("failures", 0);
        if (!cache.edit().putString(WORK + file, entry.toString()).commit()) throw new IOException();
        activeWork.add(file.toString());
    }

    private boolean journaled(String file) {
        for (Map.Entry<String, ?> item : cache.getAll().entrySet()) {
            String name = item.getKey();
            if (!name.startsWith("schedulePending.") && !name.startsWith("createPending.")) continue;
            try {
                if (file.equals(new JSONObject(String.valueOf(item.getValue())).optString("stage")))
                    return true;
            } catch (Exception unreadable) {
                return true; // An unreadable journal keeps every work copy.
            }
        }
        return false;
    }

    // Deletes a ledger file that no operation or journal needs. True when it is gone.
    private boolean releaseWork(String file) {
        activeWork.remove(file);
        String value = cache.getString(WORK + file, null);
        if (value == null || journaled(file)) return false;
        try {
            JSONObject entry = new JSONObject(value);
            if (entry.optLong("discarded") == 0) entry.put("discarded", System.currentTimeMillis());
            boolean gone;
            try {
                Files.deleteIfExists(Paths.get(file));
                gone = !Files.exists(Paths.get(file), LinkOption.NOFOLLOW_LINKS);
            } catch (IOException e) {
                gone = false;
            }
            if (!gone) {
                entry.put("failures", entry.optInt("failures") + 1);
                android.util.Log.w("SupernotePlanner", "work copy deletion pending");
            }
            cache.edit().putString(WORK + file, entry.toString()).commit();
            return gone;
        } catch (Exception e) {
            return false;
        }
    }

    private WritableMap sweepWork() {
        int tracked = 0, deleted = 0, pending = 0, retained = 0;
        long now = System.currentTimeMillis();
        for (Map.Entry<String, ?> item : new java.util.HashMap<>(cache.getAll()).entrySet()) {
            if (!item.getKey().startsWith(WORK)) continue;
            String file = item.getKey().substring(WORK.length());
            tracked++;
            if (activeWork.contains(file) || journaled(file)) { retained++; continue; }
            boolean existed = Files.exists(Paths.get(file), LinkOption.NOFOLLOW_LINKS);
            if (!releaseWork(file)) { pending++; continue; }
            if (existed) deleted++;
            try {
                JSONObject entry = new JSONObject(cache.getString(item.getKey(), "{}"));
                if (now - entry.optLong("discarded", now) >= WORK_GRACE_MS)
                    cache.edit().remove(item.getKey()).commit();
            } catch (Exception ignored) {
                // Keep the entry; the next sweep retries.
            }
        }
        WritableMap result = Arguments.createMap();
        result.putInt("tracked", tracked);
        result.putInt("deleted", deleted);
        result.putInt("pending", pending);
        result.putInt("retained", retained);
        return result;
    }

    @ReactMethod public synchronized void sweepWorkFiles(Promise p) {
        try { p.resolve(sweepWork()); }
        catch (Exception e) { p.reject("SWEEP", "作業ファイルを整理できません"); }
    }

    // Issue #7: the Nomad's screen timeout stopped the handwriting app mid-write
    // (SDK code 118). Keep the screen on while a note is written; the lock expires
    // by itself if a release is lost.
    private android.os.PowerManager.WakeLock awake;
    private int awakeHolders;

    @ReactMethod public synchronized void holdAwake(double milliseconds, Promise p) {
        try {
            if (awake == null) {
                android.os.PowerManager power =
                        (android.os.PowerManager) context.getSystemService(Context.POWER_SERVICE);
                awake = power.newWakeLock(android.os.PowerManager.SCREEN_DIM_WAKE_LOCK
                        | android.os.PowerManager.ON_AFTER_RELEASE, "SupernotePlanner:write");
                awake.setReferenceCounted(false);
            }
            awake.acquire((long) Math.max(1000, Math.min(milliseconds, 300000)));
            awakeHolders++;
            p.resolve(true);
        } catch (Exception e) { p.resolve(false); }
    }

    @ReactMethod public synchronized void releaseAwake(Promise p) {
        try {
            awakeHolders = Math.max(0, awakeHolders - 1);
            if (awakeHolders == 0 && awake != null && awake.isHeld()) awake.release();
        } catch (Exception ignored) {
            // The lock times out by itself.
        }
        p.resolve(true);
    }

    private void recoverSchedule(String key) throws Exception {
        String pendingKey = "schedulePending." + key;
        String saved = cache.getString(pendingKey, null);
        if (saved == null) return;
        JSONObject journal = new JSONObject(saved);
        String digest = noteDigest(target(key));
        if (digest.equals(journal.getString("after"))) {
            completeSchedule(key, journal, true);
        } else if (digest.equals(journal.getString("before"))) {
            completeSchedule(key, journal, false);
        } else throw new IOException("external change");
    }

    private void completeSchedule(String key, JSONObject journal, boolean applied) throws Exception {
        SharedPreferences.Editor edit = cache.edit().remove("schedulePending." + key).remove("scheduleStage." + key);
        if (applied) edit.putString(metadataKey(key), journal.getString("metadata"));
        if (!edit.commit()) throw new IOException();
        String backup = journal.getString("backup");
        try {
            if (backup.matches("planner-schedule-[a-zA-Z0-9-]+[.]bak"))
                Files.deleteIfExists(context.getFilesDir().toPath().resolve(backup));
            Path stage = updateStage(key, journal.getString("stage"));
            if (cache.contains(WORK + stage)) releaseWork(stage.toString());
            else Files.deleteIfExists(stage);
        } catch (IOException ignored) {
            // The note and manifest are already consistent; the ledger sweep retries.
        }
    }

    private String copyAndHash(Path source, Path destination, CopyOption... options) throws Exception {
        MessageDigest hash = MessageDigest.getInstance("SHA-256");
        try (InputStream data = new java.security.DigestInputStream(Files.newInputStream(source), hash)) {
            Files.copy(data, destination, options);
        }
        return hexDigest(hash);
    }

    @ReactMethod public void scheduleHashes(ReadableArray values, Promise p) {
        try {
            WritableArray hashes = Arguments.createArray();
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            for (int i = 0; i < values.size(); i++) {
                hash.update(values.getString(i).getBytes(StandardCharsets.UTF_8));
                hashes.pushString(hexDigest(hash));
            }
            p.resolve(hashes);
        } catch (Exception e) { p.reject("HASH", "予定の比較に失敗しました"); }
    }

    @ReactMethod public void scheduleKeyForPath(String filename, Promise p) {
        try {
            Path path = filename.startsWith("file://") ? Paths.get(java.net.URI.create(filename)) : Paths.get(filename);
            String basename = path.getFileName().toString();
            if (!basename.endsWith(".note")) { p.resolve(null); return; }
            String key = basename.substring(0, basename.length() - 5);
            if (key.matches("[0-9]{4}-W[0-9]{2}")) {
                Path parent = path.getParent();
                key = parent.getParent().getFileName() + "-" + parent.getFileName() + ":" + key;
            }
            p.resolve(path.normalize().equals(target(key)) ? key : null);
        } catch (Exception e) { p.resolve(null); }
    }

    @ReactMethod public synchronized void loadSchedule(String key, Promise p) {
        try {
            if (TEMPORARY_BACKGROUNDS) recoverCreatedNote(key);
            recoverSchedule(key);
            sweepWork();
            p.resolve(cache.getString(metadataKey(key), null));
        } catch (Exception e) { p.reject("RECOVERY", "予定更新の復旧状態を確認してください"); }
    }

    private String interruptedProbePhase(String key) {
        // Fault-injection dates exist only in the isolated private lab build.
        if (!PRIVATE_LAB || key == null) return "";
        switch (key) {
            case "2034-04-12": return "journal-written-before-publication";
            case "2034-05-10": return "during-png-write";
            case "2034-05-11": return "published-before-metadata";
            case "2034-05-12": return "before-purge";
            case "2034-05:2034-W20": return "during-purge";
            default: return "";
        }
    }

    private void pauseInterruptedProbe(String key, String phase) throws InterruptedException {
        if (!phase.equals(interruptedProbePhase(key)) || !key.equals(interruptedProbeKey)) return;
        interruptedProbeKey = null;
        logInterruptedProbe(phase);
        Thread.sleep(45000);
    }

    private void logInterruptedProbe(String phase) {
        android.util.Log.i("PlanCBenchmark",
                "{\"mode\":\"" + PACKAGE + "\",\"interruption\":\"" + phase + "\"}");
    }

    @ReactMethod public synchronized void armInterruptedPublishProbe(String key, Promise p) {
        if (interruptedProbePhase(key).isEmpty()) {
            p.reject("PROBE", "中断試験専用の日付を指定してください");
            return;
        }
        interruptedProbeKey = key;
        p.resolve(true);
    }

    @ReactMethod public synchronized void inspectInterruptedPublishProbe(String key, Promise p) {
        try {
            String phase = interruptedProbePhase(key);
            if (phase.isEmpty()) throw new IOException();
            String completedKey = "labInterruptedVerified." + key;
            if (cache.getBoolean(completedKey, false)) { p.resolve("completed"); return; }
            boolean pending = cache.contains("createPending." + key);
            String stage = cache.getString("stage." + key, null);
            if (stage == null) { p.resolve("fresh"); return; }
            Path active = backgroundFolder(key, stage, "active");
            Path note = target(key);
            if ("during-png-write".equals(phase)) {
                if (pending || present(note) || present(staging(key, stage))) throw new IOException();
                try (DirectoryStream<Path> files = Files.newDirectoryStream(active, ".planner-template-*.tmp")) {
                    Path partial = files.iterator().next();
                    if (!present(partial) || Files.size(partial) == 0) throw new IOException();
                }
            } else if ("before-purge".equals(phase) || "during-purge".equals(phase)) {
                if (pending || !present(note) || cache.getString(metadataKey(key), null) == null) throw new IOException();
                int pages = "during-purge".equals(phase) ? 2 : 1;
                Set<String> embedded = EmbeddedBackgrounds.hashes(note, pages);
                Path retained = backgroundFolder(key, stage, "retained");
                int count = 0;
                try (DirectoryStream<Path> files = Files.newDirectoryStream(retained, "*.png")) {
                    for (Path png : files) {
                        if (!embedded.contains(noteDigest(png))) throw new IOException();
                        count++;
                    }
                }
                if (count != 1 || embedded.size() != pages) throw new IOException();
            } else {
                if (!pending || ("published-before-metadata".equals(phase) && !present(note)))
                    throw new IOException();
                try (DirectoryStream<Path> pngs = Files.newDirectoryStream(active, "*.png")) {
                    if (!pngs.iterator().hasNext()) throw new IOException();
                }
                recoverCreatedNote(key);
                if (cache.contains("createPending." + key) || !present(note)
                        || cache.getString(metadataKey(key), null) == null) throw new IOException();
            }
            if (!cache.edit().putBoolean(completedKey, true).commit()) throw new IOException();
            logInterruptedProbe(phase + "-verified");
            p.resolve("verified");
        } catch (Exception e) { p.reject("PROBE_RECOVERY", "隔離中断試験を照合できません"); }
    }

    @ReactMethod public synchronized void publishScheduled(String key, String name, String metadata, Promise p) {
        try {
            if (TEMPORARY_BACKGROUNDS) {
                if (!name.equals(cache.getString("stage." + key, null))) throw new IOException();
                if (present(target(key))) { p.resolve(false); return; }
                JSONObject journal = new JSONObject()
                        .put("stage", name)
                        .put("sha256", noteDigest(staging(key, name)))
                        .put("metadata", metadata);
                if (!cache.edit().putString("createPending." + key, journal.toString()).commit())
                    throw new IOException();
                pauseInterruptedProbe(key, "journal-written-before-publication");
                recoverCreatedNote(key);
            } else {
                Files.move(staging(key, name), target(key));
                if (!cache.edit().putString(metadataKey(key), metadata).commit()) throw new IOException();
                releaseWork(name);
            }
            p.resolve(true);
        } catch (FileAlreadyExistsException e) { p.resolve(false); }
        catch (Exception e) { p.reject("PUBLISH", "ノートを確定できません"); }
    }

    private void recoverCreatedNote(String key) throws Exception {
        String pendingKey = "createPending." + key;
        String value = cache.getString(pendingKey, null);
        if (value == null) return;
        JSONObject journal = new JSONObject(value);
        Path stage = staging(key, journal.getString("stage"));
        Path note = target(key);
        String expected = journal.getString("sha256");
        if (!present(note)) {
            if (!expected.equals(noteDigest(stage))) throw new IOException();
            Files.move(stage, note);
            pauseInterruptedProbe(key, "published-before-metadata");
        }
        if (present(stage) || !expected.equals(noteDigest(note))) throw new IOException();
        if (!cache.edit().putString(metadataKey(key), journal.getString("metadata"))
                .remove(pendingKey).commit()) throw new IOException();
        releaseWork(stage.toString());
    }

    @ReactMethod public synchronized void beginScheduleUpdate(String key, Promise p) {
        Path stage = null;
        String reason = "予定更新の復旧状態を確認してください";
        try {
            recoverSchedule(key);
            sweepWork();
            if (cache.getString(metadataKey(key), null) == null) throw new IOException();
            reason = "元ノートを読み取れません";
            Path note = target(key);
            reason = "更新作業領域を準備できません";
            String stagingKey = "scheduleStage." + key;
            String abandoned = cache.getString(stagingKey, null);
            if (abandoned != null) {
                try { Files.deleteIfExists(updateStage(key, abandoned)); }
                catch (IOException ignored) {
                    // A previous SDK call may still own the abandoned file. Use a fresh copy.
                }
            }
            stage = note.resolveSibling(".planner-update-" + UUID.randomUUID() + ".note");
            if (!cache.edit().putString(stagingKey, stage.toString()).commit()) throw new IOException();
            registerWork(key, stage);
            reason = "作業用ノートをコピーできません";
            String digest = copyAndHash(note, stage);
            WritableMap work = Arguments.createMap();
            work.putString("stage", stage.toString());
            work.putString("digest", digest);
            p.resolve(work);
        } catch (Exception e) {
            if (stage != null && !releaseWork(stage.toString()))
                try { Files.deleteIfExists(stage); } catch (IOException ignored) {}
            p.reject("UPDATE", reason);
        }
    }

    @ReactMethod public synchronized void finishScheduleUpdate(String key, String name, String digest, String metadata, Promise p) {
        Path backup = null;
        boolean journaled = false;
        try {
            Path note = target(key);
            Path stage = updateStage(key, name);
            if (!name.equals(cache.getString("scheduleStage." + key, null))) throw new IOException();
            backup = Files.createTempFile(context.getFilesDir().toPath(), "planner-schedule-", ".bak");
            if (!digest.equals(copyAndHash(note, backup, StandardCopyOption.REPLACE_EXISTING))) throw new IOException();
            try (RandomAccessFile content = new RandomAccessFile(stage.toFile(), "rw");
                 RandomAccessFile original = new RandomAccessFile(backup.toFile(), "rw")) {
                content.getFD().sync();
                original.getFD().sync();
            }
            JSONObject journal = new JSONObject();
            journal.put("before", digest);
            journal.put("after", noteDigest(stage));
            journal.put("backup", backup.getFileName().toString());
            journal.put("stage", name);
            journal.put("metadata", metadata);
            if (!cache.edit().putString("schedulePending." + key, journal.toString()).commit()) throw new IOException();
            journaled = true;
            if (!digest.equals(noteDigest(note))) throw new IOException();
            Files.move(stage, note, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            completeSchedule(key, journal, true);
            p.resolve(true);
        } catch (Exception e) {
            if (!journaled && backup != null) try { Files.deleteIfExists(backup); } catch (IOException ignored) {}
            p.reject("UPDATE", "予定更新を確定できません");
        }
    }

    // Issue #10: read-only view of a note's schedule metadata for the update mark.
    // No recovery, sweep or note access.
    @ReactMethod public synchronized void peekSchedule(String key, Promise p) {
        try {
            WritableMap result = Arguments.createMap();
            result.putString("metadata", cache.getString(metadataKey(key), null));
            result.putBoolean("pending", cache.contains("schedulePending." + key));
            p.resolve(result);
        } catch (Exception e) { p.reject("STATUS", "予定の状態を確認できません"); }
    }

    // Issue #6 (A1): metadata of an open note whose schedule layer was replaced in the
    // note app and verified page by page. Stored only if the metadata is still the one
    // the update started from and no closed-note update is pending for the key.
    @ReactMethod public synchronized void commitOpenScheduleUpdate(String key, String previous, String metadata, Promise p) {
        try {
            if (cache.contains("schedulePending." + key)) throw new IOException();
            if (!previous.equals(cache.getString(metadataKey(key), null))) throw new IOException();
            new JSONObject(metadata);
            if (!cache.edit().putString(metadataKey(key), metadata).commit()) throw new IOException();
            p.resolve(true);
        } catch (Exception e) { p.reject("UPDATE", "予定の管理情報を更新できません"); }
    }

    // Resolves true once the work copy is gone, false while a journal needs it or its
    // deletion is pending; the ledger keeps a pending file for the next sweep.
    @ReactMethod public synchronized void discardScheduleUpdate(String key, String name, Promise p) {
        try {
            if (cache.contains("schedulePending." + key)) { p.resolve(false); return; }
            Path stage = updateStage(key, name);
            boolean gone;
            if (cache.contains(WORK + stage)) gone = releaseWork(stage.toString());
            else {
                Files.deleteIfExists(stage);
                gone = true;
            }
            String stagingKey = "scheduleStage." + key;
            if (gone && name.equals(cache.getString(stagingKey, null)) && !cache.edit().remove(stagingKey).commit())
                throw new IOException();
            p.resolve(gone);
        } catch (Exception e) { p.reject("UPDATE", "作業ファイルを整理できません"); }
    }

    // A create stage that was not published is not needed: it holds only generated
    // pages. Files outside the ledger (made by earlier versions) are left alone.
    @ReactMethod public synchronized void discard(String day, String name, Promise p) {
        try {
            Path stage = staging(day, name);
            boolean gone = cache.contains(WORK + stage) ? releaseWork(stage.toString()) : !present(stage);
            if (gone && name.equals(cache.getString("stage."+day,null)))
                cache.edit().remove("stage."+day).commit();
            p.resolve(gone);
        }
        catch (Exception e) { p.reject("TEMP", "作業ファイルが残っています"); }
    }
}
