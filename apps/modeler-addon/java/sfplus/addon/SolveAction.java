package sfplus.addon;

import java.io.File;
import java.io.IOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.function.Consumer;
import javax.swing.JButton;
import javax.swing.JPanel;
import javax.swing.SwingWorker;
import javax.swing.Timer;

/**
 * Optimal Solve, start to finish: read the open outpost (Modeler's export
 * and its live numbers), ask for the parameters, solve, show the result,
 * apply it through Modeler's undoable import, then check Modeler's own
 * numbers against the plan. If they differ, it is undone and explained.
 */
final class SolveAction {
    /** A plan is re-made at most this often when input ports turn out not to grow. */
    private static final int MAX_REPLANS = 3;

    private SolveAction() {}

    /** The gear: today's full pop-up, settings first. */
    static void open() {
        start(false);
    }

    /**
     * The Optimal Solve button: with the settings and the plan last applied, it
     * solves and applies straight away, stopping only where the full pop-up
     * would ask something (a port shortfall) or nothing can be applied. Before
     * any plan has been applied it opens the full pop-up.
     */
    static void quick() {
        start(true);
    }

    private static void start(boolean quick) {
        try {
            Context ctx = Context.take();
            if (ctx.outpost < 0) {
                message("Optimal Solve", List.of("Open an outpost first: the solve fills in the outpost you have open."));
                return;
            }
            if (ctx.version == null || !Files.exists(Driver.model(ctx.version))) {
                message("Optimal Solve", List.of("The solver's recipe data is missing.",
                    "Expected " + (ctx.version == null ? "app\\optimal-solve\\models" : Driver.model(ctx.version))));
                return;
            }
            if (quick && !ctx.params.plan.isEmpty()) {
                ctx.quick = true;
                quickRun(ctx, List.of());
                return;
            }
            background("Reading " + ctx.title + "...", () -> Driver.run(ctx.request("analyze"), ctx.dir), answer -> {
                ctx.analysis = answer;
                showParams(ctx);
            });
        } catch (Exception e) {
            ErrorReport.show("Could not read the open outpost", e);
        }
    }

    private static void showParams(Context ctx) {
        List<SolveDialog.Choice> tiers = new ArrayList<>();
        tiers.add(new SolveDialog.Choice("", "All tiers"));
        for (Object o : list(ctx.analysis.get("tiers")))
            if (o instanceof Map<?, ?> m) tiers.add(new SolveDialog.Choice(str(m.get("value")), str(m.get("label"))));
        List<SolveDialog.Alt> alts = new ArrayList<>();
        for (Object o : list(ctx.analysis.get("alternates")))
            if (o instanceof Map<?, ?> m) alts.add(new SolveDialog.Alt(str(m.get("id")), str(m.get("name")), str(m.get("machine"))));
        List<SolveDialog.Alt> raws = new ArrayList<>();
        for (Object o : list(ctx.analysis.get("raws")))
            if (o instanceof Map<?, ?> m) raws.add(new SolveDialog.Alt(str(m.get("id")), str(m.get("name")), ""));
        boolean ready = Boolean.TRUE.equals(ctx.analysis.get("ready"));
        Bridge.showPopup(SolveDialog.build(ctx.title, strings(ctx.analysis.get("lines")), ctx.params, tiers, alts, raws, ready,
            () -> {
                ctx.params.save();
                ctx.fixedPorts.clear();
                ctx.replans = 0;
                Bridge.closePopup();
                calculate(ctx, List.of());
            },
            () -> showParams(ctx)));
    }

    /** Solves every plan profile and shows the table of plans; {@code note} goes above it. */
    private static void calculate(Context ctx, List<String> note) {
        background("Calculating the plans...", () -> Driver.run(ctx.request("solve"), ctx.dir), answer -> {
            List<String> lines = new ArrayList<>(note);
            lines.addAll(strings(answer.get("lines")));
            Runnable back = () -> {
                Bridge.closePopup();
                showParams(ctx);
            };
            List<SolveDialog.Short> shorts = new ArrayList<>();
            for (Object o : list(answer.get("shortfalls")))
                if (o instanceof Map<?, ?> m)
                    shorts.add(new SolveDialog.Short(str(m.get("item")), str(m.get("name")), number(m.get("today")), number(m.get("more"))));
            if (!shorts.isEmpty()) {
                // Some fed input ports can't bring what the plans want: ask where the extra comes from, then solve again.
                Bridge.showPopup(SolveDialog.imports("Optimal Solve: " + ctx.title + ", imports", shorts,
                    strings(answer.get("openPorts")), ctx.params,
                    () -> {
                        ctx.params.save();
                        Bridge.closePopup();
                        calculate(ctx, note);
                    },
                    back));
                return;
            }
            if (!Boolean.TRUE.equals(answer.get("ready"))) {
                Bridge.showPopup(SolveDialog.lines("Optimal Solve: " + ctx.title, lines,
                    SolveDialog.button("Back", back), SolveDialog.button("Close", Bridge::closePopup)));
                return;
            }
            List<SolveDialog.Plan> plans = new ArrayList<>();
            for (Object o : list(answer.get("plans")))
                if (o instanceof Map<?, ?> m) plans.add(new SolveDialog.Plan(str(m.get("name")), strings(m.get("cells")), strings(m.get("lines"))));
            Runnable[] table = {null};
            table[0] = () -> Bridge.showPopup(SolveDialog.plans(
                "Optimal Solve: " + ctx.title + ", " + plans.size() + " plan" + (plans.size() == 1 ? "" : "s"),
                lines, strings(answer.get("columns")), plans,
                plan -> {
                    Bridge.closePopup();
                    details(ctx, plan, table[0]);
                },
                back));
            table[0].run();
        });
    }

    /** One-click solve: writes the plan last applied, made again with the settings last used. */
    private static void quickRun(Context ctx, List<String> note) {
        ctx.note = note;
        Map<String, Object> req = ctx.request("write", ctx.params.plan);
        req.put("quick", true);
        background("Optimal Solve: the " + ctx.params.plan + " plan, with your last settings...", () -> Driver.run(req, ctx.dir), answer -> {
            List<SolveDialog.Short> shorts = new ArrayList<>();
            for (Object o : list(answer.get("shortfalls")))
                if (o instanceof Map<?, ?> m)
                    shorts.add(new SolveDialog.Short(str(m.get("item")), str(m.get("name")), number(m.get("today")), number(m.get("more"))));
            Runnable full = () -> {
                Bridge.closePopup();
                open();
            };
            if (!shorts.isEmpty()) {
                Bridge.showPopup(SolveDialog.imports("Optimal Solve: " + ctx.title + ", imports", shorts,
                    strings(answer.get("openPorts")), ctx.params, "Apply",
                    () -> {
                        ctx.params.save();
                        Bridge.closePopup();
                        quickRun(ctx, note);
                    },
                    full));
                return;
            }
            if (!Boolean.TRUE.equals(answer.get("ready"))) {
                List<String> lines = new ArrayList<>(note);
                lines.addAll(strings(answer.get("lines")));
                Bridge.showPopup(SolveDialog.lines("Optimal Solve: " + ctx.title, lines,
                    SolveDialog.button("All settings...", full), SolveDialog.primaryButton("Close", Bridge::closePopup)));
                return;
            }
            apply(ctx, answer);
        });
    }

    /** One plan's details, with Apply. */
    private static void details(Context ctx, SolveDialog.Plan plan, Runnable table) {
        Bridge.showPopup(SolveDialog.details("Optimal Solve: " + ctx.title + ", " + plan.name(), plan.lines(), ctx.params,
            SolveDialog.primaryButton("Apply", () -> {
                ctx.params.plan = plan.name();
                ctx.params.save();
                Bridge.closePopup();
                background("Laying out " + ctx.title + "...", () -> Driver.run(ctx.request("write", plan.name()), ctx.dir),
                    answer -> apply(ctx, answer));
            }),
            SolveDialog.button("Back", () -> {
                Bridge.closePopup();
                table.run();
            }),
            SolveDialog.button("Close", Bridge::closePopup)));
    }

    private static void apply(Context ctx, Map<String, Object> answer) {
        File plan = new File(str(answer.get("save")));
        if (!Bridge.importFrom(plan)) {
            message("Not applied", List.of("Modeler did not load the plan. Nothing was changed."));
            return;
        }
        settle(num(answer.get("nodes")), after -> check(ctx, answer, after));
    }

    /** Waits until Modeler's numbers stop changing after the import, then hands them on. */
    private static void settle(int size, Consumer<Map<String, Object>> then) {
        String[] last = {null};
        int[] ticks = {0};
        Timer t = new Timer(200, null);
        t.addActionListener(e -> {
            ticks[0]++;
            Map<String, Object> s = State.read();
            String sig = signature(s);
            boolean sized = list(s.get("nodes")).size() == size;
            if ((sized && sig.equals(last[0])) || ticks[0] > 50) {
                t.stop();
                then.accept(s);
            }
            last[0] = sig;
        });
        t.start();
    }

    private static String signature(Map<String, Object> state) {
        StringBuilder sb = new StringBuilder();
        for (Object o : list(state.get("nodes"))) if (o instanceof Map<?, ?> m) sb.append(m.get("count")).append(';');
        return sb.toString();
    }

    /** Compares what Modeler worked out with the plan; undoes the import when they differ. */
    private static void check(Context ctx, Map<String, Object> answer, Map<String, Object> after) {
        List<Object> before = list(ctx.live.get("nodes"));
        List<Object> now = list(after.get("nodes"));
        // Input ports that didn't bring what the plan takes: what feeds them outside is fixed.
        Set<Integer> fixed = new LinkedHashSet<>();
        List<String> fixedParts = new ArrayList<>();
        for (Object o : list(answer.get("portImports"))) {
            if (!(o instanceof Map<?, ?> m)) continue;
            int k = num(m.get("k"));
            String was = flow(before, ctx.outpost, "in", k);
            String is = flow(now, ctx.outpost, "in", k);
            if (was == null || is == null) continue;
            double want = number(m.get("rate"));
            if (value(is) - value(was) < want - 1e-6 * Math.max(1, want)) {
                fixed.add(k);
                fixedParts.add(str(m.get("part")));
            }
        }
        if (!fixed.isEmpty() && ctx.replans < MAX_REPLANS) {
            Bridge.undo();
            ctx.replans++;
            ctx.fixedPorts.addAll(fixed);
            boolean many = fixedParts.size() > 1;
            List<String> note = List.of(
                "Re-planned: the " + String.join(", ", fixedParts) + " input port" + (many ? "s" : "") + " can't bring more,",
                "    because what feeds " + (many ? "them" : "it") + " outside has a fixed amount. This plan makes " + (many ? "them" : "it") + " here instead.",
                "");
            if (ctx.quick) quickRun(ctx, note);
            else calculate(ctx, note);
            return;
        }
        List<String> problems = new ArrayList<>();
        for (Object o : list(answer.get("expect"))) {
            if (!(o instanceof Map<?, ?> m)) continue;
            int i = num(m.get("i"));
            double want = number(m.get("count"));
            String got = count(now, i);
            if (got == null || Math.abs(value(got) - want) > 1e-6 * Math.max(1, want))
                problems.add(str(m.get("name")) + ": Modeler shows " + (got == null ? "?" : got) + ", the plan says " + round(want));
        }
        for (Object o : list(answer.get("keep"))) {
            int i = num(o);
            if (!Objects.equals(count(before, i), count(now, i)))
                problems.add(ctx.name(i) + " changed from " + count(before, i) + " to " + count(now, i));
        }
        int outs = connectors(before, ctx.outpost, "out").size();
        for (int k = 0; k < outs; k++) {
            String was = flow(before, ctx.outpost, "out", k);
            String is = flow(now, ctx.outpost, "out", k);
            if (was != null && !was.equals(is))
                problems.add("Output " + part(before, ctx.outpost, "out", k) + " changed from " + was + " to " + is);
        }
        for (int i = 0; i < now.size(); i++) {
            String flag = flag(now, i);
            if (flag == null || (i < before.size() && flag(before, i) != null)) continue;
            problems.add((i < before.size() ? ctx.name(i) : "A new node") + ": " + switch (flag) {
                case "?" -> "Modeler can't work out its count";
                case "mismatch" -> "its Max disagrees with the links";
                default -> "its count is negative or over its Max";
            });
        }
        if (problems.isEmpty()) {
            List<String> lines = new ArrayList<>(ctx.note);
            lines.add((ctx.quick ? "The " + ctx.params.plan + " plan, made with your last settings, is in " : "The plan is in ")
                + ctx.title + ", and Modeler's numbers match it:");
            lines.add("every machine runs at its planned count, your outputs stay the same, and there are no new conflicts.");
            lines.add("Undo (Ctrl+Z) takes it back out." + (ctx.quick ? " The gear beside Optimal Solve changes the settings." : ""));
            message("Applied", lines);
            return;
        }
        Bridge.undo();
        List<String> lines = new ArrayList<>(List.of("Modeler's numbers didn't match the plan, so it was undone:"));
        problems.stream().limit(8).forEach(p -> lines.add("    " + p));
        if (problems.size() > 8) lines.add("    and " + (problems.size() - 8) + " more");
        lines.add("Nothing was changed.");
        message("Not applied", lines);
    }

    // ---------------------------------------------------------------- helpers

    private static void message(String title, List<String> lines) {
        Bridge.showPopup(SolveDialog.lines(title, lines, SolveDialog.primaryButton("Close", Bridge::closePopup)));
    }

    /** Shows a short "working" pop-up while {@code work} runs off the Swing thread. */
    private static void background(String text, Callable<Map<String, Object>> work, Consumer<Map<String, Object>> then) {
        JPanel p = Bridge.panel();
        p.add(Bridge.label(text));
        Bridge.showPopup(p);
        new SwingWorker<Map<String, Object>, Void>() {
            @Override protected Map<String, Object> doInBackground() throws Exception { return work.call(); }
            @Override protected void done() {
                Bridge.closePopup();
                try {
                    then.accept(get());
                } catch (java.util.concurrent.ExecutionException e) {
                    ErrorReport.show("Optimal Solve failed", e.getCause());
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                } catch (RuntimeException e) {
                    ErrorReport.show("Optimal Solve failed", e);
                }
            }
        }.execute();
    }

    private static List<Object> list(Object o) {
        return o instanceof List<?> l ? new ArrayList<>(l) : List.of();
    }

    private static List<String> strings(Object o) {
        List<String> out = new ArrayList<>();
        for (Object x : list(o)) out.add(str(x));
        return out;
    }

    private static String str(Object o) { return o == null ? "" : o.toString(); }

    private static int num(Object o) {
        if (o instanceof Json.Num n) return n.intValue();
        if (o instanceof Number n) return n.intValue();
        return -1;
    }

    private static double number(Object o) {
        if (o instanceof Json.Num n) return n.doubleValue();
        if (o instanceof Number n) return n.doubleValue();
        return Double.NaN;
    }

    private static Map<?, ?> node(List<Object> nodes, int i) {
        return i >= 0 && i < nodes.size() && nodes.get(i) instanceof Map<?, ?> m ? m : Map.of();
    }

    private static String count(List<Object> nodes, int i) {
        Object c = node(nodes, i).get("count");
        return c == null ? null : c.toString();
    }

    private static String flag(List<Object> nodes, int i) {
        Object f = node(nodes, i).get("flag");
        return f == null ? null : f.toString();
    }

    private static List<Object> connectors(List<Object> nodes, int i, String side) {
        return list(node(nodes, i).get(side));
    }

    private static String flow(List<Object> nodes, int i, String side, int k) {
        List<Object> cs = connectors(nodes, i, side);
        if (k < 0 || k >= cs.size() || !(cs.get(k) instanceof Map<?, ?> c)) return null;
        Object f = c.get("flow");
        return f == null ? null : f.toString();
    }

    private static String part(List<Object> nodes, int i, String side, int k) {
        List<Object> cs = connectors(nodes, i, side);
        return k < cs.size() && cs.get(k) instanceof Map<?, ?> c ? str(c.get("part")) : "?";
    }

    /** A Modeler fraction ("15/2") as a number. */
    static double value(String fraction) {
        String[] p = fraction.trim().split("/");
        double n = new BigInteger(p[0]).doubleValue();
        return p.length == 1 ? n : n / new BigInteger(p[1]).doubleValue();
    }

    private static String round(double v) {
        return String.format(java.util.Locale.ROOT, "%.4f", v).replaceAll("0+$", "").replaceAll("\\.$", "");
    }

    /** One run's working state: the save as exported, Modeler's numbers, the choices. */
    static final class Context {
        Path dir;
        Path saveFile;
        List<Object> data;
        Map<String, Object> live;
        int outpost;
        String title;
        String version;
        SolveDialog.Params params = SolveDialog.Params.load();
        List<Integer> fixedPorts = new ArrayList<>();
        int replans;
        /** One-click solve: no pop-up unless it has to ask. */
        boolean quick;
        /** Shown above the result: why the plan was made again. */
        List<String> note = List.of();
        Map<String, Object> analysis;
        /** The outpost canvas in pixels, for fitting the layout. */
        Map<String, Object> window;
        /** Clean-up: why the Splurgers were left as they were, once a first try moved a number. */
        String splurgerNote;

        @SuppressWarnings("unchecked")
        static Context take() throws IOException {
            Context c = new Context();
            c.dir = Files.createTempDirectory("optimal-solve-");
            c.saveFile = c.dir.resolve("before.sfmd");
            Bridge.exportTo(c.saveFile.toFile());
            Map<String, Object> save = (Map<String, Object>) Json.parse(Files.readString(c.saveFile, StandardCharsets.UTF_8));
            c.data = (List<Object>) save.get("Data");
            Object o = save.get("Outpost");
            c.outpost = o instanceof Json.Num n ? n.intValue() : -1;
            c.live = State.read();
            c.title = c.outpost >= 0 ? c.name(c.outpost) : "(top level)";
            c.version = DataVersions.loaded();
            java.awt.Dimension canvas = Bridge.canvasSize();
            c.window = new LinkedHashMap<>(Map.of("width", canvas.width, "height", canvas.height));
            return c;
        }

        String name(int i) {
            if (i < 0 || i >= data.size() || !(data.get(i) instanceof Map<?, ?> n)) return "node " + i;
            Object t = n.get("Title");
            return t instanceof String s && !s.isEmpty() ? s : str(n.get("Name"));
        }

        Map<String, Object> request(String mode) {
            return request(mode, null);
        }

        /** The driver's request; {@code plan} names the plan to write. */
        Map<String, Object> request(String mode, String plan) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("mode", mode);
            m.put("version", version);
            m.put("model", Driver.model(version).toString());
            m.put("save", saveFile.toString());
            m.put("live", live);
            m.put("outpost", outpost);
            m.put("params", params.toMap());
            m.put("fixedPorts", new ArrayList<Object>(fixedPorts));
            m.put("out", dir.resolve("plan.sfmd").toString());
            m.put("window", window);
            m.put("layout", params.layout);
            if (plan != null) m.put("plan", plan);
            return m;
        }
    }
}
