package sfplus.addon;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Runs the solver: Sat-Plus-Solver's own solver, bundled as driver.mjs with
 * HiGHS and each SF+ version's model, on the Node runtime that ships with
 * the add-on (app\optimal-solve\node.exe). Requests and answers are JSON files.
 */
final class Driver {
    private static final long TIMEOUT_SECONDS = 180;

    private Driver() {}

    /** app\optimal-solve, beside the add-on's jar. */
    static Path home() {
        try {
            Path jar = Path.of(Driver.class.getProtectionDomain().getCodeSource().getLocation().toURI());
            return jar.getParent().resolve("optimal-solve");
        } catch (URISyntaxException e) {
            return Path.of("app", "optimal-solve");
        }
    }

    static Path model(String version) {
        return home().resolve("models").resolve(version).resolve("model.json");
    }

    /** Sends a request to the driver and returns its answer. Runs off the Swing thread. */
    @SuppressWarnings("unchecked")
    static Map<String, Object> run(Map<String, Object> request, Path dir) throws IOException, InterruptedException {
        Path req = dir.resolve("request.json");
        Path res = dir.resolve("response.json");
        Files.deleteIfExists(res);
        Files.writeString(req, Json.write(request), StandardCharsets.UTF_8);
        List<String> cmd = new ArrayList<>();
        cmd.add(node());
        cmd.add(home().resolve("driver.mjs").toString());
        cmd.add(req.toString());
        cmd.add(res.toString());
        Process p = new ProcessBuilder(cmd).redirectErrorStream(true).redirectOutput(dir.resolve("driver.log").toFile()).start();
        if (!p.waitFor(TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
            p.destroyForcibly();
            throw new IOException("The solver took longer than " + TIMEOUT_SECONDS + " s and was stopped.");
        }
        if (!Files.exists(res)) {
            String log = Files.exists(dir.resolve("driver.log")) ? Files.readString(dir.resolve("driver.log"), StandardCharsets.UTF_8) : "";
            throw new IOException("The solver stopped without an answer (exit " + p.exitValue() + ").\n" + log);
        }
        Object o = Json.parse(Files.readString(res, StandardCharsets.UTF_8));
        if (!(o instanceof Map<?, ?> m)) throw new IOException("The solver's answer is not readable.");
        Map<String, Object> answer = (Map<String, Object>) m;
        if (!Boolean.TRUE.equals(answer.get("ok"))) throw new IOException("The solver failed:\n" + answer.get("error"));
        return answer;
    }

    /**
     * The Node runtime: optimalsolve.node if set, else the bundled node.exe
     * (joined from its parts on first use, since it ships in pieces), else
     * node on the PATH.
     */
    static String node() throws IOException {
        String set = System.getProperty("optimalsolve.node");
        if (set != null) return set;
        Path exe = home().resolve("node.exe");
        if (!Files.exists(exe)) {
            List<Path> parts = new ArrayList<>();
            for (int k = 1; Files.exists(home().resolve("node.exe.part" + k)); k++) parts.add(home().resolve("node.exe.part" + k));
            if (!parts.isEmpty()) {
                Path tmp = home().resolve("node.exe.tmp");
                long size = 0;
                try (OutputStream out = Files.newOutputStream(tmp)) {
                    for (Path part : parts) {
                        size += Files.size(part);
                        try (InputStream in = Files.newInputStream(part)) {
                            in.transferTo(out);
                        }
                    }
                }
                if (Files.size(tmp) != size) throw new IOException("Joining node.exe from its parts failed.");
                Files.move(tmp, exe, StandardCopyOption.REPLACE_EXISTING);
                exe.toFile().setExecutable(true);
                for (Path part : parts) Files.deleteIfExists(part);
            }
        }
        if (Files.exists(exe)) {
            exe.toFile().setExecutable(true);
            return exe.toString();
        }
        return "node";
    }
}
