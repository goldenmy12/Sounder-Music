package com.sounder.music;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Writes basic tags (title, artist, album, genre, year, front cover) into FLAC (Vorbis comments +
 * PICTURE) and MP3 (ID3v2.3 / v2.4) files. Pure Java (no Android APIs) so it can be tested on a
 * desktop JVM.
 *
 * Everything the edit does not touch is kept byte for byte: other Vorbis comments (lyrics,
 * ReplayGain, MusicBrainz ids...), other metadata blocks, other ID3 frames, and the audio.
 * When the new tag fits in the old tag's space (FLAC padding / ID3 padding) the file is patched
 * in place; otherwise it is rebuilt through a temporary copy of the audio part.
 */
public final class AudioTagWriter {

    public static final class Tags {
        public String title;
        public String artist;
        public String album;
        public String genre;
        /** 0 = leave unchanged */
        public int year;
        /** Front cover (JPEG/PNG); null = leave unchanged */
        public byte[] cover;
        public String coverMime;
    }

    public static final class Result {
        public final String format;
        public final boolean inPlace;

        Result(String format, boolean inPlace) {
            this.format = format;
            this.inPlace = inPlace;
        }
    }

    public static class UnsupportedFormatException extends IOException {
        public UnsupportedFormatException(String msg) {
            super(msg);
        }
    }

    private AudioTagWriter() {}

    /**
     * Rewrites the tags of the file behind {@code channel} (opened read-write).
     * {@code tempDir} holds the audio part while the file is rebuilt (only when the tag grows).
     */
    public static Result write(FileChannel channel, Tags tags, File tempDir) throws IOException {
        return write(channel, channel, tags, tempDir);
    }

    /**
     * Same, with separate channels on the same file (Android hands out a file descriptor, whose
     * FileInputStream channel only reads and FileOutputStream channel only writes).
     */
    public static Result write(FileChannel in, FileChannel out, Tags tags, File tempDir) throws IOException {
        Io channel = new Io(in, out);
        byte[] head = new byte[10];
        readFully(channel, 0, head);
        if (head[0] == 'f' && head[1] == 'L' && head[2] == 'a' && head[3] == 'C') {
            return writeFlac(channel, 0, tags, tempDir);
        }
        if (head[0] == 'I' && head[1] == 'D' && head[2] == '3') {
            // An ID3 tag in front of a FLAC stream is legal (rare): look behind it
            long id3Len = 10 + syncsafe(head, 6) + ((head[5] & 0x10) != 0 ? 10 : 0);
            byte[] after = new byte[4];
            if (channel.in.size() > id3Len + 4) {
                readFully(channel, id3Len, after);
                if (after[0] == 'f' && after[1] == 'L' && after[2] == 'a' && after[3] == 'C') {
                    throw new UnsupportedFormatException("FLAC with ID3 header");
                }
            }
            return writeMp3(channel, tags, tempDir);
        }
        if ((head[0] & 0xFF) == 0xFF && (head[1] & 0xE0) == 0xE0) {
            return writeMp3(channel, tags, tempDir);
        }
        throw new UnsupportedFormatException("Only FLAC and MP3 tags can be written");
    }

    // ---------------------------------------------------------------- FLAC

    private static final int FLAC_STREAMINFO = 0;
    private static final int FLAC_PADDING = 1;
    private static final int FLAC_VORBIS_COMMENT = 4;
    private static final int FLAC_PICTURE = 6;

    private static final class FlacBlock {
        int type;
        byte[] data;
    }

    private static Result writeFlac(Io ch, long base, Tags tags, File tempDir) throws IOException {
        long pos = base + 4;
        List<FlacBlock> blocks = new ArrayList<>();
        boolean last = false;
        while (!last) {
            byte[] h = new byte[4];
            readFully(ch, pos, h);
            last = (h[0] & 0x80) != 0;
            int type = h[0] & 0x7F;
            int len = ((h[1] & 0xFF) << 16) | ((h[2] & 0xFF) << 8) | (h[3] & 0xFF);
            if (type == 127) throw new IOException("Invalid FLAC metadata block");
            FlacBlock b = new FlacBlock();
            b.type = type;
            b.data = new byte[len];
            readFully(ch, pos + 4, b.data);
            blocks.add(b);
            pos += 4 + len;
            if (blocks.size() > 4096) throw new IOException("FLAC metadata too long");
        }
        long audioStart = pos;
        if (blocks.isEmpty() || blocks.get(0).type != FLAC_STREAMINFO) throw new IOException("FLAC without STREAMINFO");
        // Sanity: audio frames start with the sync code 0xFFF8/0xFFF9
        byte[] sync = new byte[2];
        readFully(ch, audioStart, sync);
        if ((sync[0] & 0xFF) != 0xFF || (sync[1] & 0xFE) != 0xF8) throw new IOException("FLAC audio not found after metadata");

        // New block list: everything but padding, with the comment block (and cover) replaced
        List<FlacBlock> out = new ArrayList<>();
        boolean commentDone = false;
        for (FlacBlock b : blocks) {
            if (b.type == FLAC_PADDING) continue;
            if (b.type == FLAC_VORBIS_COMMENT) {
                if (!commentDone) {
                    out.add(vorbisBlock(b.data, tags));
                    commentDone = true;
                }
                continue;
            }
            if (b.type == FLAC_PICTURE && tags.cover != null && pictureType(b.data) == 3) continue;
            out.add(b);
        }
        if (!commentDone) out.add(1, vorbisBlock(null, tags));
        if (tags.cover != null) out.add(flacPictureBlock(tags.cover, tags.coverMime));

        int metaLen = 0;
        for (FlacBlock b : out) metaLen += 4 + b.data.length;
        long oldMetaLen = audioStart - (base + 4);
        if (metaLen + 4 <= oldMetaLen) {
            // Fits: patch in place, the rest becomes padding (audio untouched)
            int pad = (int) (oldMetaLen - metaLen - 4);
            ByteBuffer buf = ByteBuffer.wrap(serializeFlacBlocks(out, pad));
            writeFully(ch, base + 4, buf);
            ch.out.force(false);
            return new Result("flac", true);
        }
        byte[] meta = serializeFlacBlocks(out, 8192);
        rebuild(ch, base + 4, audioStart, meta, tempDir);
        return new Result("flac", false);
    }

    private static int pictureType(byte[] data) {
        if (data.length < 4) return -1;
        return ((data[0] & 0xFF) << 24) | ((data[1] & 0xFF) << 16) | ((data[2] & 0xFF) << 8) | (data[3] & 0xFF);
    }

    private static byte[] serializeFlacBlocks(List<FlacBlock> blocks, int padding) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        for (int i = 0; i < blocks.size(); i++) {
            FlacBlock b = blocks.get(i);
            boolean isLast = padding <= 0 && i == blocks.size() - 1;
            if (b.data.length > 0xFFFFFF) throw new IOException("FLAC block too large");
            bo.write((isLast ? 0x80 : 0) | (b.type & 0x7F));
            bo.write((b.data.length >> 16) & 0xFF);
            bo.write((b.data.length >> 8) & 0xFF);
            bo.write(b.data.length & 0xFF);
            bo.write(b.data);
        }
        if (padding > 0) {
            bo.write(0x80 | FLAC_PADDING);
            bo.write((padding >> 16) & 0xFF);
            bo.write((padding >> 8) & 0xFF);
            bo.write(padding & 0xFF);
            bo.write(new byte[padding]);
        }
        return bo.toByteArray();
    }

    /** Vorbis comment block keeping every field except the ones being set. */
    private static FlacBlock vorbisBlock(byte[] old, Tags tags) throws IOException {
        String vendor = "Sounder Music";
        List<String> keep = new ArrayList<>();
        if (old != null && old.length >= 8) {
            ByteBuffer bb = ByteBuffer.wrap(old).order(java.nio.ByteOrder.LITTLE_ENDIAN);
            int vlen = bb.getInt();
            if (vlen < 0 || vlen > old.length - 8) throw new IOException("Bad Vorbis comment");
            vendor = new String(old, 4, vlen, StandardCharsets.UTF_8);
            bb.position(4 + vlen);
            int n = bb.getInt();
            for (int i = 0; i < n && bb.remaining() >= 4; i++) {
                int len = bb.getInt();
                if (len < 0 || len > bb.remaining()) throw new IOException("Bad Vorbis comment");
                byte[] s = new byte[len];
                bb.get(s);
                String field = new String(s, StandardCharsets.UTF_8);
                int eq = field.indexOf('=');
                String key = eq > 0 ? field.substring(0, eq).toUpperCase(Locale.ROOT) : "";
                if (replaces(key, tags)) continue;
                keep.add(field);
            }
        }
        if (tags.title != null) keep.add("TITLE=" + tags.title);
        if (tags.artist != null) keep.add("ARTIST=" + tags.artist);
        if (tags.album != null) keep.add("ALBUM=" + tags.album);
        if (tags.genre != null) keep.add("GENRE=" + tags.genre);
        if (tags.year > 0) keep.add("DATE=" + tags.year);

        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] v = vendor.getBytes(StandardCharsets.UTF_8);
        writeLe32(bo, v.length);
        bo.write(v);
        writeLe32(bo, keep.size());
        for (String f : keep) {
            byte[] s = f.getBytes(StandardCharsets.UTF_8);
            writeLe32(bo, s.length);
            bo.write(s);
        }
        FlacBlock b = new FlacBlock();
        b.type = FLAC_VORBIS_COMMENT;
        b.data = bo.toByteArray();
        return b;
    }

    private static boolean replaces(String key, Tags tags) {
        switch (key) {
            case "TITLE": return tags.title != null;
            case "ARTIST": return tags.artist != null;
            case "ALBUM": return tags.album != null;
            case "GENRE": return tags.genre != null;
            case "DATE":
            case "YEAR": return tags.year > 0;
            default: return false;
        }
    }

    private static FlacBlock flacPictureBlock(byte[] img, String mime) throws IOException {
        int[] wh = imageSize(img);
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] m = (mime != null ? mime : "image/jpeg").getBytes(StandardCharsets.US_ASCII);
        writeBe32(bo, 3); // front cover
        writeBe32(bo, m.length);
        bo.write(m);
        writeBe32(bo, 0); // empty description
        writeBe32(bo, wh[0]);
        writeBe32(bo, wh[1]);
        writeBe32(bo, 24);
        writeBe32(bo, 0);
        writeBe32(bo, img.length);
        bo.write(img);
        FlacBlock b = new FlacBlock();
        b.type = FLAC_PICTURE;
        b.data = bo.toByteArray();
        return b;
    }

    // ---------------------------------------------------------------- MP3 (ID3v2)

    private static final class Id3Frame {
        String id;
        byte[] raw; // full frame: header + body, as found in the file
    }

    private static Result writeMp3(Io ch, Tags tags, File tempDir) throws IOException {
        int major = 3;
        long oldLen = 0;
        List<Id3Frame> frames = new ArrayList<>();
        byte[] h = new byte[10];
        readFully(ch, 0, h);
        if (h[0] == 'I' && h[1] == 'D' && h[2] == '3') {
            major = h[3];
            int flags = h[5] & 0xFF;
            int size = syncsafe(h, 6);
            oldLen = 10 + size + ((flags & 0x10) != 0 ? 10 : 0);
            if (major != 3 && major != 4) throw new UnsupportedFormatException("ID3v2." + major + " not supported");
            if ((flags & 0x80) != 0) throw new UnsupportedFormatException("Unsynchronised ID3 tag");
            byte[] body = new byte[size];
            readFully(ch, 10, body);
            int p = 0;
            if ((flags & 0x40) != 0) {
                // Extended header: skip it (not rewritten)
                int ext = major == 4 ? syncsafe(body, 0) : (be32(body, 0) + 4);
                p = ext;
            }
            while (p + 10 <= body.length) {
                if (body[p] == 0) break; // padding
                String id = new String(body, p, 4, StandardCharsets.ISO_8859_1);
                int fsize = major == 4 ? syncsafe(body, p + 4) : be32(body, p + 4);
                if (fsize < 0 || p + 10 + fsize > body.length) break;
                Id3Frame f = new Id3Frame();
                f.id = id;
                f.raw = new byte[10 + fsize];
                System.arraycopy(body, p, f.raw, 0, 10 + fsize);
                frames.add(f);
                p += 10 + fsize;
            }
        }

        List<byte[]> out = new ArrayList<>();
        for (Id3Frame f : frames) {
            if (replacesId3(f, tags)) continue;
            out.add(f.raw);
        }
        if (tags.title != null) out.add(textFrame("TIT2", tags.title, major));
        if (tags.artist != null) out.add(textFrame("TPE1", tags.artist, major));
        if (tags.album != null) out.add(textFrame("TALB", tags.album, major));
        if (tags.genre != null) out.add(textFrame("TCON", tags.genre, major));
        if (tags.year > 0) out.add(textFrame(major == 4 ? "TDRC" : "TYER", String.valueOf(tags.year), major));
        if (tags.cover != null) out.add(apicFrame(tags.cover, tags.coverMime, major));

        int framesLen = 0;
        for (byte[] f : out) framesLen += f.length;
        if (oldLen > 0 && 10 + framesLen <= oldLen) {
            int pad = (int) (oldLen - 10 - framesLen);
            writeFully(ch, 0, ByteBuffer.wrap(id3Tag(out, major, pad)));
            ch.out.force(false);
            return new Result("mp3", true);
        }
        rebuild(ch, 0, oldLen, id3Tag(out, major, 4096), tempDir);
        return new Result("mp3", false);
    }

    private static boolean replacesId3(Id3Frame f, Tags tags) throws IOException {
        switch (f.id) {
            case "TIT2": return tags.title != null;
            case "TPE1": return tags.artist != null;
            case "TALB": return tags.album != null;
            case "TCON": return tags.genre != null;
            case "TYER":
            case "TDRC": return tags.year > 0;
            case "APIC": return tags.cover != null && apicPictureType(f.raw) == 3;
            default: return false;
        }
    }

    /** Picture type of an APIC frame (encoding, mime\0, type, ...). */
    private static int apicPictureType(byte[] raw) {
        int p = 10 + 1;
        while (p < raw.length && raw[p] != 0) p++;
        p++;
        return p < raw.length ? raw[p] & 0xFF : -1;
    }

    private static byte[] textFrame(String id, String value, int major) throws IOException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        if (major == 4) {
            body.write(3); // UTF-8
            body.write(value.getBytes(StandardCharsets.UTF_8));
        } else {
            body.write(1); // UTF-16 with BOM
            body.write(0xFF);
            body.write(0xFE);
            body.write(value.getBytes(StandardCharsets.UTF_16LE));
        }
        return frame(id, body.toByteArray(), major);
    }

    private static byte[] apicFrame(byte[] img, String mime, int major) throws IOException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(0); // ISO-8859-1 description
        body.write((mime != null ? mime : "image/jpeg").getBytes(StandardCharsets.ISO_8859_1));
        body.write(0);
        body.write(3); // front cover
        body.write(0); // empty description
        body.write(img);
        return frame("APIC", body.toByteArray(), major);
    }

    private static byte[] frame(String id, byte[] body, int major) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        bo.write(id.getBytes(StandardCharsets.ISO_8859_1));
        if (major == 4) writeSyncsafe(bo, body.length);
        else writeBe32(bo, body.length);
        bo.write(0);
        bo.write(0);
        bo.write(body);
        return bo.toByteArray();
    }

    private static byte[] id3Tag(List<byte[]> frames, int major, int padding) throws IOException {
        int len = padding;
        for (byte[] f : frames) len += f.length;
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        bo.write('I');
        bo.write('D');
        bo.write('3');
        bo.write(major);
        bo.write(0);
        bo.write(0); // no flags
        writeSyncsafe(bo, len);
        for (byte[] f : frames) bo.write(f);
        bo.write(new byte[padding]);
        return bo.toByteArray();
    }

    // ---------------------------------------------------------------- helpers

    private static final class Io {
        final FileChannel in;
        final FileChannel out;

        Io(FileChannel in, FileChannel out) {
            this.in = in;
            this.out = out;
        }
    }

    /**
     * Replaces bytes [replaceFrom, replaceTo) with {@code header}, moving the rest of the file.
     * The tail (the audio) is copied to a temp file first, so a failure before the final write
     * leaves the original intact.
     */
    private static void rebuild(Io ch, long replaceFrom, long replaceTo, byte[] header, File tempDir) throws IOException {
        long size = ch.in.size();
        File tmp = File.createTempFile("sounder-tag", ".bin", tempDir);
        try {
            try (FileOutputStream fo = new FileOutputStream(tmp); FileChannel tc = fo.getChannel()) {
                long p = replaceTo;
                while (p < size) {
                    long n = ch.in.transferTo(p, Math.min(8L << 20, size - p), tc);
                    if (n <= 0) throw new IOException("Copy failed");
                    p += n;
                }
            }
            long tailLen = size - replaceTo;
            if (tmp.length() != tailLen) throw new IOException("Copy incomplete");
            writeFully(ch, replaceFrom, ByteBuffer.wrap(header));
            long dst = replaceFrom + header.length;
            try (FileInputStream fi = new FileInputStream(tmp); FileChannel tc = fi.getChannel()) {
                long p = 0;
                while (p < tailLen) {
                    long n = tc.transferTo(p, Math.min(8L << 20, tailLen - p), ch.out.position(dst + p));
                    if (n <= 0) throw new IOException("Write failed");
                    p += n;
                }
            }
            ch.out.truncate(dst + tailLen);
            ch.out.force(false);
        } finally {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    private static void readFully(Io ch, long pos, byte[] dst) throws IOException {
        ByteBuffer bb = ByteBuffer.wrap(dst);
        while (bb.hasRemaining()) {
            int n = ch.in.read(bb, pos + bb.position());
            if (n < 0) throw new IOException("Unexpected end of file");
        }
    }

    private static void writeFully(Io ch, long pos, ByteBuffer src) throws IOException {
        long p = pos;
        while (src.hasRemaining()) {
            p += ch.out.write(src, p);
        }
    }

    private static int syncsafe(byte[] b, int off) {
        return ((b[off] & 0x7F) << 21) | ((b[off + 1] & 0x7F) << 14) | ((b[off + 2] & 0x7F) << 7) | (b[off + 3] & 0x7F);
    }

    private static int be32(byte[] b, int off) {
        return ((b[off] & 0xFF) << 24) | ((b[off + 1] & 0xFF) << 16) | ((b[off + 2] & 0xFF) << 8) | (b[off + 3] & 0xFF);
    }

    private static void writeSyncsafe(OutputStream o, int v) throws IOException {
        o.write((v >> 21) & 0x7F);
        o.write((v >> 14) & 0x7F);
        o.write((v >> 7) & 0x7F);
        o.write(v & 0x7F);
    }

    private static void writeBe32(OutputStream o, int v) throws IOException {
        o.write((v >> 24) & 0xFF);
        o.write((v >> 16) & 0xFF);
        o.write((v >> 8) & 0xFF);
        o.write(v & 0xFF);
    }

    private static void writeLe32(OutputStream o, int v) throws IOException {
        o.write(v & 0xFF);
        o.write((v >> 8) & 0xFF);
        o.write((v >> 16) & 0xFF);
        o.write((v >> 24) & 0xFF);
    }

    /** Width/height of a JPEG or PNG (0,0 if unknown: allowed by the FLAC spec). */
    static int[] imageSize(byte[] img) {
        try {
            if (img.length > 24 && (img[0] & 0xFF) == 0x89 && img[1] == 'P') {
                return new int[]{be32(img, 16), be32(img, 20)};
            }
            if (img.length > 4 && (img[0] & 0xFF) == 0xFF && (img[1] & 0xFF) == 0xD8) {
                int p = 2;
                while (p + 9 < img.length) {
                    if ((img[p] & 0xFF) != 0xFF) { p++; continue; }
                    int marker = img[p + 1] & 0xFF;
                    int len = ((img[p + 2] & 0xFF) << 8) | (img[p + 3] & 0xFF);
                    if (marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC) {
                        int hgt = ((img[p + 5] & 0xFF) << 8) | (img[p + 6] & 0xFF);
                        int wid = ((img[p + 7] & 0xFF) << 8) | (img[p + 8] & 0xFF);
                        return new int[]{wid, hgt};
                    }
                    p += 2 + len;
                }
            }
        } catch (Exception ignored) {}
        return new int[]{0, 0};
    }

    /** Reads a whole stream (used for the cover bytes). */
    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        return bo.toByteArray();
    }
}
