package sfplus.addon;

import java.awt.Color;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.function.Consumer;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.SwingWorker;
import javax.swing.Timer;

/**
 * The "++" button (add a batch of parts) and the Clean up layout button.
 *
 * Add batch: one full machine (Max 1) for each part ticked in the pop-up's
 * tree (BatchTree), unlinked, on the recipe the build scored best for its
 * tier (basic recipes, or alternates too), then the clean-up. Clean up layout: the whole outpost laid out again, with
 * pass-through Splurgers taken out and hubs added where they save lines.
 *
 * Both import the new save through Modeler's undoable import, then compare
 * Modeler's numbers with what they were. Nothing but the layout and the
 * Splurgers may change: if a number does, the import is undone and done
 * again without touching the Splurgers.
 */
final class BatchAction {
    static final String BATCH_TOOLTIP = "BagelSolve: Add batch of parts adds one machine for each part you tick (Ctrl+Shift+B)";
    static final String CLEANUP_TOOLTIP = "BagelSolve: Clean up layout arranges this outpost's machines, tidies its Splurgers and gathers leftovers on the right (Ctrl+Shift+L)";
    static final Color WARN = new Color(0xe8, 0xb3, 0x4a);

    private BatchAction() {}

    // ----- Add batch of parts -----

    static void openBatch() {
        try {
            SolveAction.Context ctx = SolveAction.Context.take();
            if (!ready(ctx, "Add batch of parts")) return;
            Path file = picksFile(ctx.version);
            if (!Files.exists(file)) {
                message("Add batch of parts", List.of("The batch table for this recipe data is missing.", "Expected " + file));
                return;
            }
            @SuppressWarnings("unchecked")
            Map<String, Object> picks = (Map<String, Object>) Json.parse(Files.readString(file, StandardCharsets.UTF_8));
            BatchTree.Choice c = BatchTree.Choice.load();
            Bridge.showPopup(BatchTree.build(ctx.title, list(picks.get("tiers")), c, madeHere(ctx), parts -> {
                Bridge.closePopup();
                Map<String, Object> req = ctx.request("batch");
                req.put("picks", file.toString());
                List<Object> items = new ArrayList<>();
                for (Map<Object, Object> m : parts) items.add(str(m.get("item")));
                req.put("items", items);
                req.put("alts", c.alts);
                req.put("fluids", c.fluids);
                req.put("packager", c.packager);
                req.put("intermediates", c.intermediates);
                int n = parts.size();
                run(ctx, req, "Adding " + n + " machine" + (n == 1 ? "" : "s") + " to " + ctx.title + "...");
            }));
        } catch (Exception e) {
            ErrorReport.show("Could not read the open outpost", e);
        }
    }

    /**
     * The parts the open outpost's own nodes already make: what comes out of a
     * node directly inside it and doesn't also go in (so a Splurger that passes
     * a part on doesn't count).
     */
    private static Set<String> madeHere(SolveAction.Context ctx) {
        Set<String> out = new HashSet<>();
        for (Object o : list(ctx.live.get("nodes"))) {
            if (!(o instanceof Map<?, ?> n) || num(n.get("parent")) != ctx.outpost) continue;
            Set<String> in = new HashSet<>();
            for (Object k : list(n.get("in"))) if (k instanceof Map<?, ?> m && m.get("part") != null) in.add(str(m.get("part")));
            for (Object k : list(n.get("out")))
                if (k instanceof Map<?, ?> m && m.get("part") != null && !in.contains(str(m.get("part")))) out.add(str(m.get("part")));
        }
        return out;
    }

    // ----- Clean up layout -----

    static void openCleanup() {
        try {
            SolveAction.Context ctx = SolveAction.Context.take();
            if (!ready(ctx, "Clean up layout")) return;
            run(ctx, ctx.request("cleanup"), "Cleaning up " + ctx.title + "...");
        } catch (Exception e) {
            ErrorReport.show("Could not read the open outpost", e);
        }
    }

    // ----- Both -----

    private static boolean ready(SolveAction.Context ctx, String title) {
        if (ctx.outpost < 0) {
            message(title, List.of("Open an outpost first: this works on the outpost you have open."));
            return false;
        }
        if (ctx.version == null || !Files.exists(Driver.model(ctx.version))) {
            message(title, List.of("BagelSolve's recipe data is missing.",
                "Expected " + (ctx.version == null ? "app\\optimal-solve\\models" : Driver.model(ctx.version))));
            return false;
        }
        return true;
    }

    private static Path picksFile(String version) {
        return Driver.model(version).resolveSibling("batch.json");
    }

    /** Runs the driver, imports its save, and checks that Modeler's numbers didn't move. */
    private static void run(SolveAction.Context ctx, Map<String, Object> req, String working) {
        background(working, () -> Driver.run(req, ctx.dir), answer -> {
            File save = new File(str(answer.get("save")));
            if (!Bridge.importFrom(save)) {
                message("Not changed", List.of("Modeler did not load the new layout. Nothing was changed."));
                return;
            }
            settle(num(answer.get("nodes")), after -> check(ctx, req, answer, after));
        });
    }

    private static void check(SolveAction.Context ctx, Map<String, Object> req, Map<String, Object> answer, Map<String, Object> after) {
        List<Object> before = list(ctx.live.get("nodes"));
        List<Object> now = list(after.get("nodes"));
        List<Object> renumber = list(answer.get("renumber"));
        List<String> moved = new ArrayList<>();
        for (int i = 0; i < before.size(); i++) {
            int j = renumber.isEmpty() ? i : num(renumber.get(i));
            if (j < 0) continue;
            if (!same(node(before, i), node(now, j))) moved.add(ctx.name(i));
        }
        for (Object o : list(answer.get("added"))) {
            String c = str(node(now, num(o)).get("count"));
            if (!c.equals("1")) moved.add(str(node(now, num(o)).get("count")) + " for a new machine");
        }
        Map<?, ?> spl = answer.get("splurgers") instanceof Map<?, ?> m ? m : Map.of();
        int removed = num(spl.get("removed"));
        int addedHubs = num(spl.get("added"));
        int gathered = num(spl.get("gathered"));
        boolean touched = removed > 0 || addedHubs > 0 || gathered > 0;
        if (!moved.isEmpty() && touched && !Boolean.FALSE.equals(req.get("splurgers"))) {
            // A Splurger change moved a number: the layout alone, Splurgers as they were.
            Bridge.undo();
            req.put("splurgers", false);
            run(ctx, req, "Laying out " + ctx.title + " again, Splurgers as they were...");
            ctx.splurgerNote = "Splurgers left as they were: changing them moved Modeler's numbers at " + String.join(", ", first(moved, 4)) + ".";
            return;
        }
        if (!moved.isEmpty()) {
            Bridge.undo();
            message("Not changed", List.of(
                "Modeler's numbers moved after the clean-up, so it was undone: " + String.join(", ", first(moved, 6)) + ".",
                "Please report it with your save."));
            return;
        }
        List<String> lines = new ArrayList<>();
        if (ctx.splurgerNote != null) lines.add(ctx.splurgerNote);
        if (removed > 0) lines.add("Took out " + removed + " Splurger" + (removed == 1 ? "" : "s") + " that only passed a belt on or split it.");
        if (gathered > 0) lines.add("Gathered " + gathered + " leftover part" + (gathered == 1 ? "" : "s") + " into Splurgers on the right, one per part.");
        if (addedHubs > 0) lines.add("Added " + addedHubs + " Splurger" + (addedHubs == 1 ? "" : "s") + " where one draws fewer lines than linking every machine to every other.");
        if (!lines.isEmpty()) {
            boolean batch = "batch".equals(req.get("mode"));
            int n = list(answer.get("added")).size();
            if (batch) lines.add(0, "Added " + n + " machine" + (n == 1 ? "" : "s") + ", below the rest of the outpost.");
            lines.add("Nothing Modeler calculates changed" + (batch ? " in the machines you had" : "") + ". Undo takes it all back.");
            message((batch ? "Add batch of parts: " : "Clean up layout: ") + ctx.title, lines);
        }
    }

    /** Count, limit, flags and every connector's part and flow are the same. */
    private static boolean same(Map<?, ?> a, Map<?, ?> b) {
        if (!Objects.equals(a.get("count"), b.get("count")) || !Objects.equals(a.get("flag"), b.get("flag"))) return false;
        for (String side : new String[] {"in", "out"}) {
            List<Object> x = list(a.get(side));
            List<Object> y = list(b.get(side));
            if (x.size() != y.size()) return false;
            for (int k = 0; k < x.size(); k++) {
                Map<?, ?> cx = x.get(k) instanceof Map<?, ?> m ? m : Map.of();
                Map<?, ?> cy = y.get(k) instanceof Map<?, ?> m ? m : Map.of();
                if (!Objects.equals(cx.get("part"), cy.get("part")) || !Objects.equals(cx.get("flow"), cy.get("flow"))) return false;
            }
        }
        return true;
    }

    /** Waits until Modeler's numbers stop changing after the import, then hands them on. */
    private static void settle(int size, Consumer<Map<String, Object>> then) {
        String[] last = {null};
        int[] ticks = {0};
        Timer t = new Timer(200, null);
        t.addActionListener(e -> {
            ticks[0]++;
            Map<String, Object> s = State.read();
            StringBuilder sig = new StringBuilder();
            for (Object o : list(s.get("nodes"))) if (o instanceof Map<?, ?> m) sig.append(m.get("count")).append(';');
            boolean sized = list(s.get("nodes")).size() == size;
            if ((sized && sig.toString().equals(last[0])) || ticks[0] > 50) {
                t.stop();
                then.accept(s);
            }
            last[0] = sig.toString();
        });
        t.start();
    }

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
                    ErrorReport.show("BagelSolve failed", e.getCause());
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                } catch (RuntimeException e) {
                    ErrorReport.show("BagelSolve failed", e);
                }
            }
        }.execute();
    }

    private static void message(String title, List<String> lines) {
        Bridge.showPopup(SolveDialog.lines(title, lines, SolveDialog.primaryButton("Close", Bridge::closePopup)));
    }

    private static List<String> first(List<String> xs, int n) {
        if (xs.size() <= n) return xs;
        List<String> out = new ArrayList<>(xs.subList(0, n));
        out.add("and " + (xs.size() - n) + " more");
        return out;
    }

    private static Map<?, ?> node(List<Object> nodes, int i) {
        return i >= 0 && i < nodes.size() && nodes.get(i) instanceof Map<?, ?> m ? m : Map.of();
    }

    private static List<Object> list(Object o) { return o instanceof List<?> l ? new ArrayList<>(l) : List.of(); }

    private static String str(Object o) { return o == null ? "" : o.toString(); }

    private static int num(Object o) {
        if (o instanceof Json.Num n) return n.intValue();
        if (o instanceof Number n) return n.intValue();
        return -1;
    }
}
