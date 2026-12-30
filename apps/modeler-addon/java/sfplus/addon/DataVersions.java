package sfplus.addon;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

/**
 * Which SF+ mod version's recipes Modeler shows. Modeler reads
 * game_data/game_data.json once at start, so the add-on keeps one file per
 * version in game_data/versions/&lt;version&gt;/ and copies the chosen one into
 * place before Modeler starts. The choice is kept in optimal-solve.json next
 * to Modeler's own settings.json. Paths are relative, as Modeler's are.
 */
final class DataVersions {
    static final Path VERSIONS = Path.of("game_data", "versions");
    static final Path ACTIVE = Path.of("game_data", "game_data.json");
    static final Path ORIGINAL = Path.of("game_data", "game_data.original.json");
    /** Used until another version is picked, even when a newer one ships (Charles's choice). */
    static final String DEFAULT = "2026.4.842";

    private static String loaded;

    private DataVersions() {}

    /** Versions shipped with the add-on, newest first. */
    static List<String> available() {
        if (!Files.isDirectory(VERSIONS)) return List.of();
        try (Stream<Path> s = Files.list(VERSIONS)) {
            List<String> out = new ArrayList<>();
            s.filter(p -> Files.isRegularFile(p.resolve("game_data.json")))
                .map(p -> p.getFileName().toString())
                .forEach(out::add);
            out.sort(Comparator.comparing(DataVersions::sortKey).reversed());
            return out;
        } catch (IOException e) {
            return List.of();
        }
    }

    private static String sortKey(String v) {
        StringBuilder sb = new StringBuilder();
        for (String part : v.split("\\.")) sb.append(String.format("%08d", parseOr(part))).append('.');
        return sb.toString();
    }

    private static int parseOr(String s) {
        try {
            return Integer.parseInt(s);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /** The version Modeler loaded at start, or null if the add-on's data is missing. */
    static String loaded() { return loaded; }

    static String chosen() {
        List<String> all = available();
        String v = settings().get("dataVersion") instanceof String s ? s : null;
        if (v != null && all.contains(v)) return v;
        if (all.contains(DEFAULT)) return DEFAULT;
        return all.isEmpty() ? null : all.get(0);
    }

    static void choose(String version) throws IOException {
        Map<String, Object> s = settings();
        s.put("dataVersion", version);
        Settings.write(s);
    }

    /** Puts the chosen version's recipes in place; runs before Modeler reads them. */
    static void applyAtStartup() throws IOException {
        String v = chosen();
        if (v == null) return;
        Path src = VERSIONS.resolve(v).resolve("game_data.json");
        if (Files.exists(ACTIVE) && !Files.exists(ORIGINAL) && !sameAsAnyVersion(ACTIVE)) {
            Files.copy(ACTIVE, ORIGINAL);
        }
        if (!Files.exists(ACTIVE) || !Arrays.equals(Files.readAllBytes(ACTIVE), Files.readAllBytes(src))) {
            Path tmp = ACTIVE.resolveSibling("game_data.json.tmp");
            Files.copy(src, tmp, StandardCopyOption.REPLACE_EXISTING);
            Files.move(tmp, ACTIVE, StandardCopyOption.REPLACE_EXISTING);
        }
        loaded = v;
    }

    private static boolean sameAsAnyVersion(Path file) throws IOException {
        byte[] bytes = Files.readAllBytes(file);
        for (String v : available()) {
            if (Arrays.equals(bytes, Files.readAllBytes(VERSIONS.resolve(v).resolve("game_data.json")))) return true;
        }
        return false;
    }

    private static Map<String, Object> settings() { return Settings.read(); }
}
