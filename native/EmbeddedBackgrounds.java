package jp.planner.nomad;

import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class EmbeddedBackgrounds {
    private static final int MAX_BLOCK = 8 * 1024 * 1024;
    private static final long PNG_SIGNATURE = 0x89504e470d0a1a0aL;

    private EmbeddedBackgrounds() {}

    static Set<String> hashes(Path note, int pages) throws IOException, NoSuchAlgorithmException {
        if (pages < 1 || pages > 2) throw new IOException("unexpected page count");
        Set<String> hashes = new HashSet<>();
        try (RandomAccessFile file = new RandomAccessFile(note.toFile(), "r")) {
            long end = file.length() - Integer.BYTES;
            if (end < Integer.BYTES) throw new IOException("truncated note");
            file.seek(end);
            long footerOffset = unsignedLittleEndian(file);
            String footer = index(file, footerOffset, end);
            for (int i = 1; i <= pages; i++) {
                long pageOffset = offset(footer, "PAGE" + i);
                String page = index(file, pageOffset, footerOffset);
                long backgroundOffset = offset(page, "BGLAYER");
                String background = index(file, backgroundOffset, pageOffset);
                byte[] png = block(file, offset(background, "LAYERBITMAP"), backgroundOffset);
                if (png.length < 33 || java.nio.ByteBuffer.wrap(png).getLong() != PNG_SIGNATURE)
                    throw new IOException("embedded background is not PNG");
                byte[] digest = MessageDigest.getInstance("SHA-256").digest(png);
                StringBuilder hash = new StringBuilder();
                for (byte b : digest) hash.append(String.format(java.util.Locale.ROOT, "%02x", b));
                hashes.add(hash.toString());
            }
            if (footer.contains("<PAGE" + (pages + 1) + ":")) throw new IOException("extra page");
        }
        return hashes;
    }

    private static String index(RandomAccessFile file, long start, long limit) throws IOException {
        return new String(block(file, start, limit), StandardCharsets.ISO_8859_1);
    }

    private static byte[] block(RandomAccessFile file, long start, long limit) throws IOException {
        if (start < 0 || start > limit - Integer.BYTES) throw new IOException("invalid note offset");
        file.seek(start);
        long size = unsignedLittleEndian(file);
        if (size == 0 || size > MAX_BLOCK || size > limit - file.getFilePointer())
            throw new IOException("invalid note block length");
        byte[] content = new byte[(int) size];
        file.readFully(content);
        return content;
    }

    private static long offset(String index, String key) throws IOException {
        Matcher field = Pattern.compile("<" + key + ":([0-9]{1,10})>").matcher(index);
        if (!field.find()) throw new IOException("missing " + key);
        long value = Long.parseLong(field.group(1));
        if (field.find()) throw new IOException("duplicate " + key);
        return value;
    }

    private static long unsignedLittleEndian(RandomAccessFile file) throws IOException {
        return Integer.toUnsignedLong(Integer.reverseBytes(file.readInt()));
    }
}
