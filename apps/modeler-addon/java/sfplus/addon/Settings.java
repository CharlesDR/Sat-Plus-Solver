package sfplus.addon;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.LinkedHashMap;
import java.util.Map;

/** The add-on's own settings file, optimal-solve.json beside Modeler's settings.json. */
final class Settings {
    static final Path FILE = Path.of("optimal-solve.json");

    private Settings() {}

    @SuppressWarnings("unchecked")
    static Map<String, Object> read() {
        try {
            if (Files.exists(FILE)) {
                Object o = Json.parse(Files.readString(FILE, StandardCharsets.UTF_8));
                if (o instanceof Map<?, ?> m) return (Map<String, Object>) m;
            }
        } catch (IOException | RuntimeException e) {
            // A broken settings file falls back to the defaults.
        }
        return new LinkedHashMap<>();
    }

    static void write(Map<String, Object> settings) throws IOException {
        Path tmp = FILE.resolveSibling(FILE.getFileName() + ".tmp");
        Files.writeString(tmp, Json.write(settings), StandardCharsets.UTF_8);
        Files.move(tmp, FILE, StandardCopyOption.REPLACE_EXISTING);
    }
}
