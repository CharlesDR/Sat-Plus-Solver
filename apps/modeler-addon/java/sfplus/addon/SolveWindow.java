package sfplus.addon;

import static sfplus.addon.SolveAction.list;
import static sfplus.addon.SolveAction.number;
import static sfplus.addon.SolveAction.str;
import static sfplus.addon.SolveAction.strings;

import java.awt.BorderLayout;
import java.awt.CardLayout;
import java.awt.Color;
import java.awt.Component;
import java.awt.Cursor;
import java.awt.Dimension;
import java.awt.FlowLayout;
import java.awt.Font;
import java.awt.GridBagConstraints;
import java.awt.GridBagLayout;
import java.awt.GridLayout;
import java.awt.Insets;
import java.awt.event.MouseAdapter;
import java.awt.event.MouseEvent;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.swing.BorderFactory;
import javax.swing.BoxLayout;
import javax.swing.JButton;
import javax.swing.JComponent;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.SwingWorker;

/**
 * Optimal Solve in one window: the outpost and its settings on the left, the
 * plans and the picked plan's details on the right, one Apply. Any change to a
 * setting or a port-shortfall answer solves again; the window stays open.
 */
final class SolveWindow {
    /** Rows a details list shows before "+ N more". */
    private static final int CARD_ROWS = 4;
    /** Longest name a details row shows in full; longer ones end in "..." with the name as a tooltip. */
    private static final int NAME_CHARS = 38;

    private final SolveAction.Context ctx;
    private final List<SolveDialog.Choice> tiers = new ArrayList<>();
    private final List<SolveDialog.Alt> alts = new ArrayList<>();
    private final List<SolveDialog.Alt> raws = new ArrayList<>();
    /** Shortfall answers this window picked by default, not yet saved: saved on Apply. */
    private final Map<String, String> tentative = new LinkedHashMap<>();
    /** Every port shortfall seen in this window, so its answer can still be changed after it is met. */
    private final Map<String, SolveDialog.Short> shorts = new LinkedHashMap<>();
    private List<String> openPorts = List.of();
    private List<String> note;

    private JPanel root = Bridge.panel();
    private final JPanel cols = Bridge.row(new BorderLayout(18, 0));
    private final JPanel left = column();
    private final JPanel right = column();
    private final JLabel status = Bridge.label(" ");
    private final JButton apply = SolveDialog.primaryButton("Apply", this::applyPlan);
    private final Color fg;
    private final Color bg;
    private final Color dim;
    private final Color cardBg;
    private final Color line;
    private static final Color AMBER = new Color(0xd9, 0xa4, 0x41);
    private static final Color PICKED = new Color(0x3d, 0x4a, 0x5f);

    private List<SolveDialog.Plan> plans = List.of();
    private String selected = "";
    private boolean busy;
    private boolean dirty;
    /** The size the window had when it was last shown; Modeler doesn't resize a pop-up after that. */
    private Dimension shownAt;

    private SolveWindow(SolveAction.Context ctx, List<String> note) {
        this.ctx = ctx;
        this.note = note;
        tiers.add(new SolveDialog.Choice("", "All"));
        for (Object o : list(ctx.analysis.get("tiers")))
            if (o instanceof Map<?, ?> m) tiers.add(new SolveDialog.Choice(str(m.get("value")), str(m.get("label"))));
        for (Object o : list(ctx.analysis.get("alternates")))
            if (o instanceof Map<?, ?> m) alts.add(new SolveDialog.Alt(str(m.get("id")), str(m.get("name")), str(m.get("machine"))));
        for (Object o : list(ctx.analysis.get("raws")))
            if (o instanceof Map<?, ?> m) raws.add(new SolveDialog.Alt(str(m.get("id")), str(m.get("name")), ""));
        fg = status.getForeground();
        bg = root.getBackground();
        dim = mix(fg, bg, 0.55);
        cardBg = mix(Color.WHITE, bg, 0.04);
        line = mix(Color.WHITE, bg, 0.18);

        root.add(Bridge.label("Optimal Solve: " + ctx.title));
        root.add(Bridge.label(" "));
        cols.add(left, BorderLayout.WEST);
        cols.add(right, BorderLayout.CENTER);
        root.add(cols);
        root.add(Bridge.label(" "));
        root.add(status);
        root.add(Bridge.label(" "));
        JPanel buttons = Bridge.row(new GridLayout(1, 0, 8, 0));
        buttons.add(apply);
        buttons.add(SolveDialog.button("Close", Bridge::closePopup));
        root.add(buttons);
        apply.setEnabled(false);
        buildLeft();
    }

    /** Opens the window on the first solve's answer. */
    static void show(SolveAction.Context ctx, Map<String, Object> answer, List<String> note) {
        SolveWindow w = new SolveWindow(ctx, note);
        w.handle(answer);
        w.open();
    }

    private void open() {
        shownAt = cols.getPreferredSize();
        Bridge.showPopup(root);
    }

    // ------------------------------------------------------------- solving

    /** Solves again with the current settings; a change while it runs solves once more after. */
    private void recalc() {
        if (busy) {
            dirty = true;
            return;
        }
        busy = true;
        apply.setEnabled(false);
        status.setText("Updating...");
        Map<String, Object> req = ctx.request("solve");
        if (req.get("params") instanceof Map<?, ?> p && p.get("shortfall") instanceof Map<?, ?> sf) {
            @SuppressWarnings("unchecked")
            Map<String, Object> answers = (Map<String, Object>) sf;
            answers.putAll(tentative);
        }
        new SwingWorker<Map<String, Object>, Void>() {
            @Override protected Map<String, Object> doInBackground() throws Exception { return Driver.run(req, ctx.dir); }
            @Override protected void done() {
                busy = false;
                try {
                    Map<String, Object> answer = get();
                    if (dirty) {
                        dirty = false;
                        recalc();
                        return;
                    }
                    handle(answer);
                } catch (java.util.concurrent.ExecutionException e) {
                    status.setText("The solve failed.");
                    ErrorReport.show("Optimal Solve failed", e.getCause());
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
        }.execute();
    }

    private void handle(Map<String, Object> answer) {
        List<String> top = new ArrayList<>(note);
        note = List.of();
        boolean asked = false;
        for (Object o : list(answer.get("shortfalls")))
            if (o instanceof Map<?, ?> m) {
                SolveDialog.Short s = new SolveDialog.Short(str(m.get("item")), str(m.get("name")), number(m.get("today")), number(m.get("more")));
                shorts.put(s.item(), s);
                if (!ctx.params.shortfall.containsKey(s.item()) && !tentative.containsKey(s.item())) {
                    tentative.put(s.item(), "new");
                    asked = true;
                }
            }
        if (answer.get("openPorts") != null) openPorts = strings(answer.get("openPorts"));
        buildLeft();
        if (asked) {
            // New shortfalls: solve again with the default answer, which the box on the left can change.
            note = top;
            recalc();
            return;
        }
        right.removeAll();
        for (String t : top) if (!t.isBlank()) right.add(colored(Bridge.label(t.trim()), AMBER));
        if (!Boolean.TRUE.equals(answer.get("ready"))) {
            plans = List.of();
            for (String l : strings(answer.get("lines"))) right.add(Bridge.label(l));
            status.setText("No plan to apply with these settings.");
            apply.setText("Apply");
            apply.setEnabled(false);
            refresh();
            return;
        }
        plans = new ArrayList<>();
        Map<String, Map<?, ?>> details = new LinkedHashMap<>();
        for (Object o : list(answer.get("plans")))
            if (o instanceof Map<?, ?> m) {
                SolveDialog.Plan plan = new SolveDialog.Plan(str(m.get("name")), strings(m.get("cells")));
                plans.add(plan);
                details.put(plan.name(), m.get("details") instanceof Map<?, ?> d ? d : Map.of());
            }
        if (plans.stream().noneMatch(p -> p.name().equals(selected)))
            selected = plans.stream().anyMatch(p -> p.name().equals(ctx.params.plan)) ? ctx.params.plan : plans.get(0).name();
        right.add(heading("Plans (vs " + plans.get(0).name() + ")"));
        for (String l : strings(answer.get("lines"))) right.add(colored(Bridge.label(l), dim));
        CardLayout cards = new CardLayout();
        JPanel shown = Bridge.row(cards);
        for (var e : details.entrySet()) shown.add(details(e.getValue()), e.getKey());
        JLabel title = heading(selected);
        right.add(table(strings(answer.get("columns")), plan -> {
            selected = plan.name();
            cards.show(shown, selected);
            title.setText(selected);
            apply.setText("Apply " + selected);
        }));
        right.add(Bridge.label(" "));
        right.add(title);
        right.add(shown);
        cards.show(shown, selected);
        apply.setText("Apply " + selected);
        apply.setEnabled(true);
        status.setText("Up to date. Ctrl+Z undoes the whole plan.");
        refresh();
    }

    private void applyPlan() {
        if (busy || selected.isEmpty()) return;
        ctx.params.plan = selected;
        ctx.params.shortfall.putAll(tentative);
        ctx.params.save();
        Bridge.closePopup();
        String plan = selected;
        SolveAction.background("Laying out " + ctx.title + "...", () -> Driver.run(ctx.request("write", plan), ctx.dir),
            answer -> SolveAction.apply(ctx, answer));
    }

    /** A setting changed: keep it for next time and solve again. */
    private void changed() {
        ctx.params.save();
        buildLeft();
        recalc();
    }

    // ------------------------------------------------------------- left side

    private void buildLeft() {
        SolveDialog.Params p = ctx.params;
        left.removeAll();
        JPanel facts = Bridge.row(new GridBagLayout());
        facts.setBorder(BorderFactory.createEmptyBorder(0, 0, 4, 0));
        GridBagConstraints c = new GridBagConstraints();
        c.anchor = GridBagConstraints.WEST;
        c.insets = new Insets(1, 0, 1, 12);
        c.gridy = 0;
        for (Object o : list(ctx.analysis.get("facts")))
            if (o instanceof Map<?, ?> m) {
                c.gridx = 0;
                facts.add(colored(Bridge.label(str(m.get("label"))), dim), c);
                c.gridx = 1;
                JLabel text = Bridge.label(str(m.get("text")));
                List<String> all = strings(m.get("all"));
                if (!all.isEmpty()) text.setToolTipText("<html>" + String.join("<br>", all) + "</html>");
                facts.add(text, c);
                c.gridy++;
            }
        left.add(facts);
        left.add(heading("Settings"));
        left.add(row("Priority", Bridge.dropdown(SolveDialog.PRIORITY, SolveDialog.pick(SolveDialog.PRIORITY, p.priority), ch -> {
            if (!ch.value().equals(p.priority)) { p.priority = ch.value(); changed(); }
        })));
        left.add(row("Your machines", Bridge.dropdown(SolveDialog.MACHINES, SolveDialog.pick(SolveDialog.MACHINES, p.machines), ch -> {
            if (!ch.value().equals(p.machines)) { p.machines = ch.value(); changed(); }
        })));
        List<SolveDialog.Choice> altChoices = SolveDialog.alternates(p);
        left.add(row("Alternates", Bridge.dropdown(altChoices, SolveDialog.pick(altChoices, p.alternates), ch -> {
            if (!ch.value().equals(p.alternates)) { p.alternates = ch.value(); changed(); }
        }), SolveDialog.button("Choose...", () -> SolveDialog.pick("Alternate recipes the solve may use", alts, p.chosenAlternates, chosen -> {
            p.chosenAlternates = chosen;
            p.alternates = chosen.isEmpty() ? "off" : "chosen";
            changed();
        }))));
        List<String> avoided = new ArrayList<>();
        for (SolveDialog.Alt r : raws) if (p.avoid.contains(r.id())) avoided.add(r.name());
        JLabel avoid = Bridge.label(avoided.isEmpty() ? "None" : String.join(", ", avoided));
        avoid.setToolTipText("One extra plan mines none of these; it's left out when it can't be done");
        left.add(row("Exclude", avoid, SolveDialog.button("Choose...", () -> SolveDialog.pick("Raws one plan may not mine", raws, p.avoid, chosen -> {
            p.avoid = chosen;
            changed();
        }))));
        left.add(row("Max tier", Bridge.dropdown(tiers, SolveDialog.pick(tiers, p.maxTier), ch -> {
            if (!ch.value().equals(p.maxTier)) { p.maxTier = ch.value(); changed(); }
        })));
        left.add(row("Layout", Bridge.dropdown(SolveDialog.LAYOUTS, SolveDialog.pick(SolveDialog.LAYOUTS, p.layout), ch -> {
            // Only Apply lays out, so the plans stay as they are.
            p.layout = ch.value();
            p.save();
        })));
        if (!p.shortfall.isEmpty()) {
            left.add(row("Port answers", Bridge.label(p.shortfall.size() + " saved"), SolveDialog.button("Forget", () -> {
                p.shortfall.clear();
                tentative.clear();
                shorts.clear();
                changed();
            })));
        }
        left.add(row("Recipe data", SolveDialog.versionControl()));
        if (!shorts.isEmpty()) left.add(shortBox());
        refresh();
    }

    /** The port shortfall box: per part, what it has, how much more the plans want, and where the extra comes from. */
    private JComponent shortBox() {
        JPanel box = column();
        box.setBorder(BorderFactory.createCompoundBorder(BorderFactory.createEmptyBorder(12, 0, 0, 0),
            BorderFactory.createCompoundBorder(BorderFactory.createLineBorder(AMBER), BorderFactory.createEmptyBorder(6, 8, 6, 8))));
        box.add(colored(Bridge.label("Port shortfall"), AMBER));
        for (SolveDialog.Short s : shorts.values()) {
            String answer = ctx.params.shortfall.getOrDefault(s.item(), tentative.getOrDefault(s.item(), "new"));
            JLabel amounts = Bridge.label("has " + num(s.today()) + ", short " + num(s.more()));
            box.add(row(s.name(), amounts, Bridge.dropdown(SolveDialog.SHORTFALL, SolveDialog.pick(SolveDialog.SHORTFALL, answer), ch -> {
                if (ch.value().equals(answer)) return;
                ctx.params.shortfall.put(s.item(), ch.value());
                tentative.remove(s.item());
                changed();
            })));
        }
        if (!openPorts.isEmpty())
            box.add(colored(Bridge.label("Unfed ports, may take more: " + String.join(", ", openPorts)), dim));
        return box;
    }

    // ------------------------------------------------------------- right side

    /** The plans: one clickable row each; clicking picks it. */
    private JComponent table(List<String> columns, java.util.function.Consumer<SolveDialog.Plan> onPick) {
        JPanel grid = Bridge.row(new GridBagLayout());
        grid.setBorder(BorderFactory.createCompoundBorder(BorderFactory.createLineBorder(line), BorderFactory.createEmptyBorder(4, 4, 4, 4)));
        GridBagConstraints c = new GridBagConstraints();
        c.fill = GridBagConstraints.HORIZONTAL;
        c.gridy = 0;
        c.gridx = 0;
        grid.add(cell(""), c);
        for (int k = 0; k < columns.size(); k++) {
            c.gridx = k + 1;
            grid.add(colored(cell(columns.get(k)), dim), c);
        }
        List<List<JLabel>> rows = new ArrayList<>();
        for (SolveDialog.Plan plan : plans) {
            List<JLabel> cells = new ArrayList<>();
            c.gridy++;
            c.gridx = 0;
            cells.add(cell(""));
            for (String text : plan.cells()) cells.add(cell(text));
            for (JLabel l : cells) {
                grid.add(l, c);
                c.gridx++;
            }
            rows.add(cells);
        }
        Runnable paint = () -> {
            for (int r = 0; r < plans.size(); r++) {
                boolean on = plans.get(r).name().equals(selected);
                for (JLabel l : rows.get(r)) {
                    l.setOpaque(on);
                    l.setBackground(PICKED);
                }
                rows.get(r).get(0).setText(on ? "●" : "○");
            }
            grid.repaint();
        };
        for (int r = 0; r < plans.size(); r++) {
            SolveDialog.Plan plan = plans.get(r);
            MouseAdapter click = new MouseAdapter() {
                @Override public void mouseClicked(MouseEvent e) {
                    onPick.accept(plan);
                    paint.run();
                }
            };
            for (JLabel l : rows.get(r)) {
                l.addMouseListener(click);
                l.setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
            }
        }
        paint.run();
        return grid;
    }

    /** A plan's details: headline numbers, then its lists of name and value, then notes. */
    private JComponent details(Map<?, ?> d) {
        JPanel p = column();
        JPanel chips = Bridge.row(new FlowLayout(FlowLayout.LEFT, 0, 0));
        for (Object o : list(d.get("chips")))
            if (o instanceof Map<?, ?> m) {
                JPanel chip = column();
                chip.setOpaque(true);
                chip.setBackground(cardBg);
                chip.setBorder(BorderFactory.createCompoundBorder(BorderFactory.createLineBorder(line), BorderFactory.createEmptyBorder(4, 10, 4, 10)));
                JLabel value = Bridge.label(str(m.get("value")));
                value.setFont(value.getFont().deriveFont(Font.BOLD, value.getFont().getSize2D() + 3));
                chip.add(value);
                chip.add(colored(Bridge.label(str(m.get("label"))), dim));
                JPanel gap = Bridge.row(new BorderLayout());
                gap.setBorder(BorderFactory.createEmptyBorder(0, 0, 8, 8));
                gap.add(chip);
                chips.add(gap);
            }
        p.add(chips);
        JPanel grid = Bridge.row(new GridLayout(0, 3, 8, 8));
        for (Object o : list(d.get("cards")))
            if (o instanceof Map<?, ?> m) grid.add(card(str(m.get("title")), str(m.get("unit")), list(m.get("rows"))));
        p.add(grid);
        for (String n : strings(d.get("notes"))) p.add(colored(Bridge.label(n), dim));
        return p;
    }

    private JComponent card(String title, String unit, List<Object> rows) {
        JPanel card = Bridge.row(new GridBagLayout());
        card.setOpaque(true);
        card.setBackground(cardBg);
        card.setBorder(BorderFactory.createCompoundBorder(BorderFactory.createLineBorder(line), BorderFactory.createEmptyBorder(5, 8, 5, 8)));
        GridBagConstraints c = new GridBagConstraints();
        c.gridy = 0;
        c.weightx = 1;
        c.anchor = GridBagConstraints.WEST;
        c.gridx = 0;
        card.add(colored(Bridge.label(title), dim), c);
        c.gridx = 1;
        c.weightx = 0;
        c.anchor = GridBagConstraints.EAST;
        card.add(colored(Bridge.label(unit), dim), c);
        List<String> rest = new ArrayList<>();
        for (int r = 0; r < rows.size(); r++) {
            if (!(rows.get(r) instanceof Map<?, ?> m)) continue;
            String name = str(m.get("name"));
            String value = str(m.get("value"));
            if (r >= CARD_ROWS && rows.size() > CARD_ROWS + 1) {
                rest.add(name + "  " + value);
                continue;
            }
            c.gridy++;
            c.gridx = 0;
            c.weightx = 1;
            c.anchor = GridBagConstraints.WEST;
            JLabel n = Bridge.label(name.length() > NAME_CHARS ? name.substring(0, NAME_CHARS - 3) + "..." : name);
            if (name.length() > NAME_CHARS) n.setToolTipText(name);
            card.add(n, c);
            c.gridx = 1;
            c.weightx = 0;
            c.anchor = GridBagConstraints.EAST;
            card.add(Bridge.label(value), c);
        }
        if (!rest.isEmpty()) {
            c.gridy++;
            c.gridx = 0;
            c.anchor = GridBagConstraints.WEST;
            JLabel more = colored(Bridge.label("+ " + rest.size() + " more"), dim);
            more.setToolTipText("<html>" + String.join("<br>", rest) + "</html>");
            card.add(more, c);
        }
        // Rows top-aligned whatever the card's height in the grid.
        c.gridy++;
        c.weighty = 1;
        card.add(Bridge.label(""), c);
        return card;
    }

    // ------------------------------------------------------------- widgets

    private void refresh() {
        // A column that was measured while invalid keeps its old sizes until invalidated by hand.
        left.invalidate();
        right.invalidate();
        root.revalidate();
        root.repaint();
        // Modeler sizes a pop-up when it opens: show it again when the content no longer fits,
        // unless a picker or dropdown list is open over it (it scrolls meanwhile).
        if (root.isShowing() && !cols.getPreferredSize().equals(shownAt) && onTop()) {
            Bridge.closePopup();
            // Modeler's pop-up panel keeps the size it first measured, so the content moves to a fresh one.
            JPanel fresh = Bridge.panel();
            for (Component c : root.getComponents()) fresh.add(c);
            root = fresh;
            open();
        }
    }

    /** Whether the window is the top pop-up: Modeler stacks them in one layered pane, one layer each. */
    private boolean onTop() {
        if (!(javax.swing.SwingUtilities.getAncestorOfClass(javax.swing.JLayeredPane.class, root) instanceof javax.swing.JLayeredPane stack))
            return false;
        Component[] top = stack.getComponentsInLayer(stack.highestLayer());
        return top.length > 0 && javax.swing.SwingUtilities.isDescendingFrom(root, top[0]);
    }

    /** A top-to-bottom column whose rows keep their own height and line up on the left. */
    private JPanel column() {
        JPanel p = Bridge.row(null);
        p.setLayout(new BoxLayout(p, BoxLayout.Y_AXIS));
        p.addContainerListener(new java.awt.event.ContainerAdapter() {
            @Override public void componentAdded(java.awt.event.ContainerEvent e) {
                if (e.getChild() instanceof JComponent c) {
                    c.setAlignmentX(Component.LEFT_ALIGNMENT);
                    c.setMaximumSize(new Dimension(Integer.MAX_VALUE, c.getPreferredSize().height));
                }
            }
        });
        return p;
    }

    private JLabel heading(String text) {
        JLabel l = colored(Bridge.label(text), dim);
        l.setBorder(BorderFactory.createEmptyBorder(8, 0, 4, 0));
        return l;
    }

    private JLabel cell(String text) {
        JLabel l = Bridge.label(text);
        l.setBorder(BorderFactory.createEmptyBorder(3, 6, 3, 10));
        return l;
    }

    private static JLabel colored(JLabel l, Color c) {
        l.setForeground(c);
        return l;
    }

    /** A labelled settings row: the label, the control, then any buttons. */
    private static JPanel row(String label, Component control, Component... buttons) {
        JPanel row = Bridge.row(new BorderLayout(12, 0));
        JLabel l = Bridge.label(label);
        l.setPreferredSize(new Dimension(Math.max(l.getPreferredSize().width, 120), l.getPreferredSize().height));
        row.add(l, BorderLayout.WEST);
        row.add(control, BorderLayout.CENTER);
        if (buttons.length > 0) {
            JPanel b = Bridge.row(new FlowLayout(FlowLayout.RIGHT, 6, 0));
            for (Component x : buttons) b.add(x);
            row.add(b, BorderLayout.EAST);
        }
        row.setAlignmentX(Component.LEFT_ALIGNMENT);
        row.setBorder(BorderFactory.createEmptyBorder(2, 0, 2, 0));
        return row;
    }

    private static Color mix(Color a, Color b, double t) {
        return new Color((int) Math.round(a.getRed() * t + b.getRed() * (1 - t)),
            (int) Math.round(a.getGreen() * t + b.getGreen() * (1 - t)),
            (int) Math.round(a.getBlue() * t + b.getBlue() * (1 - t)));
    }

    private static String num(double v) {
        return SolveDialog.rate(v).replace("/min", "");
    }
}
