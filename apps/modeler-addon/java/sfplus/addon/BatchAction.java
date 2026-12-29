package sfplus.addon;

import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.GridBagConstraints;
import java.awt.GridBagLayout;
import java.awt.GridLayout;
import java.awt.Insets;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.Callable;
import java.util.function.Consumer;
import javax.swing.JButton;
import javax.swing.JCheckBox;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.SwingUtilities;
import javax.swing.SwingWorker;
import javax.swing.Timer;

/**
 * The "++" button (add a batch of parts) and the Clean up layout button.
 *
 * Add batch: one full machine (Max 1) for each part a tier unlocks, unlinked,
 * on the recipe the build scored best (basic recipes, or alternates too),
 * then the clean-up. Clean up layout: the whole outpost laid out again, with
 * pass-through Splurgers taken out and hubs added where they save lines.
 *
 * Both import the new save through Modeler's undoable import, then compare
 * Modeler's numbers with what they were. Nothing but the layout and the
 * Splurgers may change: if a number does, the import is undone and done
 * again without touching the Splurgers.
 */
final class BatchAction {
    static final String BATCH_TOOLTIP = "BagelSolve: Add batch of parts adds one machine for each part a tier unlocks";
    static final String CLEANUP_TOOLTIP = "BagelSolve: Clean up layout arranges this outpost's machines (and tidies its Splurgers)";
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
            Map<String, Object> s = Settings.read();
            Choice c = new Choice();
            List<Object> tiers = list(picks.get("tiers"));
            c.tier = num(s.get("batchTier"));
            if (tiers.stream().noneMatch(t -> t instanceof Map<?, ?> m && num(m.get("tier")) == c.tier))
                c.tier = tiers.isEmpty() ? 0 : num(((Map<?, ?>) tiers.get(0)).get("tier"));
            c.alts = Boolean.TRUE.equals(s.get("batchAlts"));
            c.unscored = !Boolean.FALSE.equals(s.get("batchUnscored"));
            c.fluids = Boolean.TRUE.equals(s.get("batchFluids"));
            c.packager = Boolean.TRUE.equals(s.get("batchPackager"));
            showBatch(ctx, tiers, c);
        } catch (Exception e) {
            ErrorReport.show("Could not read the open outpost", e);
        }
    }

    /** The pop-up's choices, kept for next time. */
    private static final class Choice {
        int tier;
        boolean alts;
        boolean unscored;
        boolean fluids;
        boolean packager;

        void save() {
            try {
                Map<String, Object> s = Settings.read();
                s.put("batchTier", tier);
                s.put("batchAlts", alts);
                s.put("batchUnscored", unscored);
                s.put("batchFluids", fluids);
                s.put("batchPackager", packager);
                Settings.write(s);
            } catch (IOException ignored) {
                // The choices are only a convenience; the batch works without them.
            }
        }
    }

    private record Tier(int tier, int count) {
        @Override public String toString() { return "T" + tier + " (" + count + " part" + (count == 1 ? "" : "s") + ")"; }
    }

    /** Shows the pop-up again for a new choice, in place of this one (after a dropdown list has closed). */
    private static void redraw(SolveAction.Context ctx, List<Object> tiers, Choice c) {
        SwingUtilities.invokeLater(() -> {
            Bridge.closePopup();
            showBatch(ctx, tiers, c);
        });
    }

    private static void showBatch(SolveAction.Context ctx, List<Object> tiers, Choice c) {
        List<Tier> options = new ArrayList<>();
        Tier selected = null;
        List<Object> parts = List.of();
        for (Object o : tiers) {
            if (!(o instanceof Map<?, ?> m)) continue;
            List<Object> ps = choose(list(m.get(c.alts ? "alts" : "basic")), c, true);
            Tier t = new Tier(num(m.get("tier")), ps.size());
            options.add(t);
            if (t.tier() == c.tier) {
                selected = t;
                parts = ps;
            }
        }
        JPanel p = Bridge.panel();
        p.add(Bridge.label("Add batch of parts: " + ctx.title));
        p.add(Bridge.label(" "));
        p.add(Bridge.label("Adds one full machine (Max 1) for each part the tier unlocks. They are not linked;"));
        p.add(Bridge.label("Clean up layout then arranges the whole outpost. One Undo takes it all back."));
        p.add(Bridge.label(" "));
        JPanel tierRow = Bridge.row(new BorderLayout(12, 0));
        tierRow.add(Bridge.label("Tier"), BorderLayout.WEST);
        tierRow.add(Bridge.dropdown(options, selected, t -> {
            c.tier = t.tier();
            redraw(ctx, tiers, c);
        }), BorderLayout.CENTER);
        p.add(tierRow);
        JPanel radio = Bridge.row(new GridLayout(1, 0, 16, 0));
        JCheckBox basic = Bridge.checkBox();
        JCheckBox alts = Bridge.checkBox();
        basic.setSelected(!c.alts);
        alts.setSelected(c.alts);
        basic.addItemListener(e -> {
            if (basic.isSelected() == !c.alts) return;
            c.alts = !basic.isSelected();
            redraw(ctx, tiers, c);
        });
        alts.addItemListener(e -> {
            if (alts.isSelected() == c.alts) return;
            c.alts = alts.isSelected();
            redraw(ctx, tiers, c);
        });
        radio.add(Bridge.checkRow("Basic recipes", basic));
        radio.add(Bridge.checkRow("Include alts", alts));
        JPanel recipeRow = Bridge.row(new BorderLayout(12, 0));
        recipeRow.add(Bridge.label("Recipes"), BorderLayout.WEST);
        recipeRow.add(radio, BorderLayout.CENTER);
        p.add(recipeRow);
        JPanel include = Bridge.row(new GridLayout(1, 0, 16, 0));
        JCheckBox fluids = Bridge.checkBox();
        fluids.setSelected(c.fluids);
        fluids.addItemListener(e -> {
            if (fluids.isSelected() == c.fluids) return;
            c.fluids = fluids.isSelected();
            redraw(ctx, tiers, c);
        });
        JCheckBox packager = Bridge.checkBox();
        packager.setSelected(c.packager);
        packager.addItemListener(e -> {
            if (packager.isSelected() == c.packager) return;
            c.packager = packager.isSelected();
            redraw(ctx, tiers, c);
        });
        include.add(Bridge.checkRow("Liquids and gases", fluids));
        include.add(Bridge.checkRow("Packager recipes", packager));
        JPanel includeRow = Bridge.row(new BorderLayout(12, 0));
        includeRow.add(Bridge.label("Include"), BorderLayout.WEST);
        includeRow.add(include, BorderLayout.CENTER);
        p.add(includeRow);
        p.add(Bridge.label(" "));

        int altCount = 0;
        Map<String, List<String>> why = new LinkedHashMap<>();
        for (Object o : parts)
            if (o instanceof Map<?, ?> m) {
                if (Boolean.TRUE.equals(m.get("alt"))) altCount++;
                if (!Boolean.TRUE.equals(m.get("scored"))) why.computeIfAbsent(str(m.get("why")), k -> new ArrayList<>()).add(str(m.get("part")));
            }
        int unscored = why.values().stream().mapToInt(List::size).sum();
        p.add(Bridge.label(parts.size() + " machines" + (c.alts ? ", " + altCount + " with an alternate" : "")
            + ". Each part gets the recipe whose chain uses the least scarcity-weighted raws by T" + c.tier + ":"));
        p.add(table(parts));
        if (unscored > 0) {
            p.add(Bridge.label(" "));
            warn(p, "* Needs something from outside T" + c.tier + ": scored with it brought in, or with the fluid left over.");
            for (Map.Entry<String, List<String>> e : why.entrySet())
                for (String line : wrap("   " + capital(e.getKey()) + ": ", e.getValue(), 120)) warn(p, line);
            warn(p, "   Their machines are added like the others. Untick to leave them out:");
            JCheckBox keep = Bridge.checkBox();
            keep.setSelected(c.unscored);
            keep.addItemListener(e -> {
                if (keep.isSelected() == c.unscored) return;
                c.unscored = keep.isSelected();
                redraw(ctx, tiers, c);
            });
            p.add(Bridge.checkRow("Add parts that need something from outside the tier", keep));
        }
        p.add(Bridge.label(" "));
        int adding = choose(parts, c, false).size();
        JPanel buttons = Bridge.row(new GridLayout(1, 0, 8, 0));
        JButton add = Bridge.button("Add " + adding + " machine" + (adding == 1 ? "" : "s"));
        add.setEnabled(adding > 0);
        add.addActionListener(e -> {
            c.save();
            Bridge.closePopup();
            Map<String, Object> req = ctx.request("batch");
            req.put("picks", picksFile(ctx.version).toString());
            req.put("tier", c.tier);
            req.put("alts", c.alts);
            req.put("unscored", c.unscored);
            req.put("fluids", c.fluids);
            req.put("packager", c.packager);
            run(ctx, req, "Adding " + adding + " machines to " + ctx.title + "...");
        });
        buttons.add(add);
        JButton close = Bridge.button("Close");
        close.addActionListener(e -> Bridge.closePopup());
        buttons.add(close);
        p.add(buttons);
        Bridge.showPopup(p);
    }

    /**
     * The parts the batch adds, each on the recipe it shows: fluid parts only when
     * ticked, and a Packager recipe swapped for the part's best other recipe (or the
     * part left out) unless ticked. Mirrors chooseParts in src/batch.ts. With
     * {@code shown}, parts that need something from outside the tier stay, to list.
     */
    private static List<Object> choose(List<Object> parts, Choice c, boolean shown) {
        List<Object> out = new ArrayList<>();
        for (Object o : parts) {
            if (!(o instanceof Map<?, ?> m)) continue;
            if (Boolean.TRUE.equals(m.get("fluid")) && !c.fluids) continue;
            Map<Object, Object> pick = new LinkedHashMap<>(m);
            if (Boolean.TRUE.equals(m.get("packager")) && !c.packager) {
                if (!(m.get("other") instanceof Map<?, ?> other)) continue;
                pick.remove("why");
                pick.putAll(other);
            }
            if (!shown && !c.unscored && !Boolean.TRUE.equals(pick.get("scored"))) continue;
            out.add(pick);
        }
        return out;
    }

    /** Part, machine, recipe: in two or three groups side by side, so a big tier still fits. */
    private static JPanel table(List<Object> parts) {
        JPanel grid = Bridge.row(new GridBagLayout());
        GridBagConstraints g = new GridBagConstraints();
        g.anchor = GridBagConstraints.WEST;
        g.insets = new Insets(1, 6, 1, 18);
        int groups = parts.size() > 40 ? 3 : parts.size() > 8 ? 2 : 1;
        int rows = Math.max(1, (parts.size() + groups - 1) / groups);
        String[] head = {"Part", "Machine", "Recipe"};
        g.gridy = 0;
        for (int side = 0; side < groups; side++)
            for (int k = 0; k < 3; k++) {
                g.gridx = side * 3 + k;
                grid.add(Bridge.label(head[k]), g);
            }
        for (int r = 0; r < parts.size(); r++) {
            if (!(parts.get(r) instanceof Map<?, ?> m)) continue;
            boolean scored = Boolean.TRUE.equals(m.get("scored"));
            String[] cells = {
                str(m.get("part")) + (scored ? "" : " *"),
                str(m.get("machine")),
                str(m.get("recipe")) + (Boolean.TRUE.equals(m.get("alt")) ? " (alt)" : "")};
            g.gridy = 1 + r % rows;
            for (int k = 0; k < 3; k++) {
                g.gridx = (r / rows) * 3 + k;
                JLabel l = Bridge.label(cells[k]);
                if (!scored) l.setForeground(WARN);
                grid.add(l, g);
            }
        }
        return grid;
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
        boolean touched = removed > 0 || addedHubs > 0;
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
        Bridge.showPopup(SolveDialog.lines(title, lines, SolveDialog.button("Close", Bridge::closePopup)));
    }

    private static void warn(JPanel p, String text) {
        JLabel l = Bridge.label(text);
        l.setForeground(WARN);
        p.add(l);
    }

    /** "head" then the items, comma-separated, wrapped at {@code width} characters. */
    private static List<String> wrap(String head, List<String> items, int width) {
        List<String> out = new ArrayList<>();
        StringBuilder line = new StringBuilder(head);
        for (int k = 0; k < items.size(); k++) {
            String item = items.get(k) + (k < items.size() - 1 ? ", " : ".");
            if (line.length() + item.length() > width && line.length() > head.length()) {
                out.add(line.toString().stripTrailing());
                line = new StringBuilder("      ");
            }
            line.append(item);
        }
        out.add(line.toString());
        return out;
    }

    private static String capital(String s) { return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1); }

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
