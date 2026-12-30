package sfplus.addon;

import java.awt.BorderLayout;
import java.awt.Component;
import java.awt.Dimension;
import java.awt.FlowLayout;
import java.awt.GridLayout;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeSet;
import javax.swing.BorderFactory;
import javax.swing.BoxLayout;
import javax.swing.JButton;
import javax.swing.JCheckBox;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.JScrollPane;
import javax.swing.JTextField;
import javax.swing.event.DocumentEvent;
import javax.swing.event.DocumentListener;

/**
 * The Optimal Solve pieces the window ({@link SolveWindow}) and the one-click
 * solve share: the choices (each starting from the web app's defaults), the
 * pickers, the imports pop-up, messages and the saved parameters.
 */
final class SolveDialog {
    private SolveDialog() {}

    /** A dropdown entry: shows {@code label}, stands for {@code value}. */
    record Choice(String value, String label) {
        @Override public String toString() { return label; }
    }

    /** An entry a picker offers: an alternate recipe (with its machine) or a raw resource (machine ""). */
    record Alt(String id, String name, String machine) {
        String label() { return machine.isEmpty() ? name : name + " (" + machine + ")"; }
    }

    static final List<Choice> PRIORITY = List.of(
        new Choice("provided", "Provided inputs first"),
        new Choice("optimal", "Optimal chain first"));

    static final List<Choice> MACHINES = List.of(
        new Choice("scale", "Can scale"),
        new Choice("keep", "Keep as is"));

    static final List<Choice> LAYOUTS = List.of(
        new Choice("all", "Redo whole outpost"),
        new Choice("beside", "Add beside yours"));

    /** Where the extra comes from when a fed input port can't bring all the plans want. */
    static final List<Choice> SHORTFALL = List.of(
        new Choice("new", "New input port"),
        new Choice("make", "Make it here"),
        new Choice("port", "Existing port"));

    static List<Choice> alternates(Params params) {
        return List.of(
            new Choice("off", "Off"),
            new Choice("all", "All"),
            new Choice("chosen", "Chosen (" + params.chosenAlternates.size() + ")"));
    }

    static Choice pick(List<Choice> list, String value) {
        for (Choice c : list) if (c.value().equals(value)) return c;
        return list.get(0);
    }

    /** A result or message pop-up: lines, then buttons. */
    static JPanel lines(String title, List<String> lines, JButton... buttons) {
        JPanel p = Bridge.panel();
        p.add(Bridge.label(title));
        p.add(Bridge.label(" "));
        for (String line : lines) p.add(Bridge.label(line.isEmpty() ? " " : line));
        p.add(Bridge.label(" "));
        JPanel row = Bridge.row(new GridLayout(1, 0, 8, 0));
        for (JButton b : buttons) row.add(b);
        p.add(row);
        return p;
    }

    /** A part the plans want more of than its fed input ports bring today. */
    record Short(String item, String name, double today, double more) {}

    /**
     * The imports pop-up: per part, how the extra comes in. Show the plans
     * keeps the answers (in {@code params}) and solves again.
     */
    static JPanel imports(String title, List<Short> shorts, List<String> openPorts, Params params,
                          Runnable onShow, Runnable onBack) {
        return imports(title, shorts, openPorts, params, "Show the plans", onShow, onBack);
    }

    /** {@code go} names the button that goes on: one-click solve applies the plan straight away. */
    static JPanel imports(String title, List<Short> shorts, List<String> openPorts, Params params, String go,
                          Runnable onShow, Runnable onBack) {
        JPanel p = Bridge.panel();
        p.add(Bridge.label(title));
        p.add(Bridge.label(" "));
        p.add(Bridge.label("The plans want more than these input ports bring in today. How should the extra come in?"));
        p.add(Bridge.label("Your answers are kept for next time."));
        p.add(Bridge.label(" "));
        JPanel grid = Bridge.row(new java.awt.GridBagLayout());
        java.awt.GridBagConstraints c = new java.awt.GridBagConstraints();
        c.anchor = java.awt.GridBagConstraints.WEST;
        c.insets = new java.awt.Insets(3, 6, 3, 18);
        c.gridy = 0;
        String[] head = {"Part", "Today", "Plans want up to", "Bring the extra in by"};
        for (int k = 0; k < head.length; k++) {
            c.gridx = k;
            grid.add(Bridge.label(head[k]), c);
        }
        Map<String, String> picked = new LinkedHashMap<>();
        for (Short s : shorts) {
            picked.put(s.item(), params.shortfall.getOrDefault(s.item(), "new"));
            c.gridy++;
            c.gridx = 0;
            grid.add(Bridge.label(s.name()), c);
            c.gridx = 1;
            grid.add(Bridge.label(rate(s.today())), c);
            c.gridx = 2;
            grid.add(Bridge.label("+" + rate(s.more())), c);
            c.gridx = 3;
            grid.add(Bridge.dropdown(SHORTFALL, pick(SHORTFALL, picked.get(s.item())), ch -> picked.put(s.item(), ch.value())), c);
        }
        p.add(grid);
        p.add(Bridge.label(" "));
        p.add(Bridge.label("New input port: the new machines get it through a new port, which the parent shows as an open input."));
        p.add(Bridge.label("Make it here: the plan builds it from raws. Existing port: the parent has to send more."));
        if (!openPorts.isEmpty()) {
            boolean one = openPorts.size() == 1;
            p.add(Bridge.label(String.join(", ", openPorts) + " come" + (one ? "s" : "") + " in through "
                + (one ? "a port" : "ports") + " nothing feeds yet, so " + (one ? "it" : "they") + " may take more without asking."));
        }
        p.add(Bridge.label(" "));
        JPanel buttons = Bridge.row(new GridLayout(1, 0, 8, 0));
        buttons.add(primaryButton(go, () -> {
            params.shortfall.putAll(picked);
            onShow.run();
        }));
        buttons.add(button("Back", onBack));
        buttons.add(button("Close", Bridge::closePopup));
        p.add(buttons);
        return p;
    }

    private static final java.text.DecimalFormat RATE =
        new java.text.DecimalFormat("#,##0.##", java.text.DecimalFormatSymbols.getInstance(Locale.ROOT));

    /** A rate per minute, as the plans show it: "1,335/min", "96.2/min". */
    static String rate(double v) {
        synchronized (RATE) {
            return RATE.format(v) + "/min";
        }
    }

    /** A plan the table offers: its row of cells. */
    record Plan(String name, List<String> cells) {}

    static JButton primaryButton(String text, Runnable action) {
        return Bridge.primary(button(text, action));
    }

    static JButton button(String text, Runnable action) {
        JButton b = Bridge.button(text);
        b.addActionListener(e -> action.run());
        return b;
    }

    /** A picker: a filter, a check box per entry, and Done, which hands over the ticked ids. */
    static void pick(String title, List<Alt> alts, List<String> selected, java.util.function.Consumer<List<String>> onDone) {
        JPanel p = Bridge.panel();
        p.add(Bridge.label(title));
        p.add(Bridge.label(" "));
        JTextField filter = Bridge.textField();
        JPanel filterRow = Bridge.row(new BorderLayout(12, 0));
        filterRow.add(Bridge.label("Filter"), BorderLayout.WEST);
        filterRow.add(filter, BorderLayout.CENTER);
        p.add(filterRow);
        JPanel list = Bridge.row(new GridLayout(0, 1, 0, 2));
        // A column that closes up over hidden rows, so a filter leaves no gaps.
        list.setLayout(new BoxLayout(list, BoxLayout.Y_AXIS));
        Map<Alt, JCheckBox> boxes = new LinkedHashMap<>();
        Map<Alt, Component> rows = new LinkedHashMap<>();
        for (Alt a : alts) {
            JCheckBox box = Bridge.checkBox();
            box.setSelected(selected.contains(a.id()));
            JButton r = Bridge.checkRow(a.label(), box);
            r.setAlignmentX(Component.LEFT_ALIGNMENT);
            r.setMaximumSize(new Dimension(Integer.MAX_VALUE, r.getPreferredSize().height));
            boxes.put(a, box);
            rows.put(a, r);
            list.add(r);
        }
        JPanel top = Bridge.row(new BorderLayout());
        top.add(list, BorderLayout.NORTH);
        JScrollPane scroll = new JScrollPane(top);
        scroll.setBorder(BorderFactory.createEmptyBorder());
        scroll.getViewport().setBackground(p.getBackground());
        scroll.getVerticalScrollBar().setUnitIncrement(18);
        scroll.setPreferredSize(new Dimension(520, 380));
        p.add(scroll);
        filter.getDocument().addDocumentListener(new DocumentListener() {
            private void apply() {
                String f = filter.getText().trim().toLowerCase(Locale.ROOT);
                rows.forEach((a, r) -> r.setVisible(f.isEmpty() || a.label().toLowerCase(Locale.ROOT).contains(f)));
                list.revalidate();
                list.repaint();
            }
            @Override public void insertUpdate(DocumentEvent e) { apply(); }
            @Override public void removeUpdate(DocumentEvent e) { apply(); }
            @Override public void changedUpdate(DocumentEvent e) { apply(); }
        });
        p.add(Bridge.label(" "));
        JPanel buttons = Bridge.row(new GridLayout(1, 0, 8, 0));
        buttons.add(button("Tick shown", () -> rows.forEach((a, r) -> { if (r.isVisible()) boxes.get(a).setSelected(true); })));
        buttons.add(button("Clear shown", () -> rows.forEach((a, r) -> { if (r.isVisible()) boxes.get(a).setSelected(false); })));
        buttons.add(primaryButton("Done", () -> {
            TreeSet<String> chosen = new TreeSet<>();
            boxes.forEach((a, b) -> { if (b.isSelected()) chosen.add(a.id()); });
            Bridge.closePopup();
            onDone.accept(new ArrayList<>(chosen));
        }));
        p.add(buttons);
        Bridge.showPopup(p);
    }

    static Component versionControl() {
        JPanel row = Bridge.row(new BorderLayout(8, 0));
        String loaded = DataVersions.loaded();
        String chosen = DataVersions.chosen();
        JLabel label = Bridge.label(loaded == null ? "Modeler's own" : "SF+ " + shortVersion(loaded)
            + (chosen != null && !chosen.equals(loaded) ? " (" + shortVersion(chosen) + " after restart)" : ""));
        row.add(label, BorderLayout.CENTER);
        JPanel buttons = Bridge.row(new FlowLayout(FlowLayout.RIGHT, 6, 0));
        List<JButton> all = new ArrayList<>();
        for (String v : DataVersions.available()) {
            if (v.equals(chosen)) continue;
            JButton b = Bridge.button("Use " + shortVersion(v));
            b.setToolTipText("Modeler reads recipes at start: restart it to switch to SF+ " + v);
            b.addActionListener(e -> {
                try {
                    DataVersions.choose(v);
                    label.setText("SF+ " + shortVersion(loaded) + " (" + shortVersion(v) + " after restart)");
                    for (JButton o : all) o.setEnabled(o != b);
                } catch (IOException ex) {
                    ErrorReport.show("Could not save the version choice", ex);
                }
            });
            all.add(b);
            buttons.add(b);
        }
        row.add(buttons, BorderLayout.EAST);
        return row;
    }

    /** "2026.4.858" as "858": the build number is what tells the versions apart. */
    private static String shortVersion(String v) {
        return v == null ? "" : v.substring(v.lastIndexOf('.') + 1);
    }

    /** The solve parameters, kept between runs in optimal-solve.json. */
    static final class Params {
        String priority = "provided";
        String alternates = "off";
        List<String> chosenAlternates = new ArrayList<>();
        String maxTier = "";
        /** Raws one extra plan may not mine; SAM until changed. */
        List<String> avoid = new ArrayList<>(List.of("sam"));
        /** Existing machines: "scale" (may change, outputs stay the same) or "keep". */
        String machines = "scale";
        /** Per part (item id): "new", "make" or "port", where the extra comes from when a fed input port can't bring it. */
        Map<String, String> shortfall = new LinkedHashMap<>();
        /** How Apply lays out the outpost: "all" redoes it, "beside" adds the new machines beside yours. */
        String layout = "all";
        /** The plan last applied (its name in the table); one-click solve applies it again. Empty until the first Apply. */
        String plan = "";

        static Params load() {
            Params p = new Params();
            if (Settings.read().get("params") instanceof Map<?, ?> m) {
                if (m.get("priority") instanceof String s) p.priority = s;
                if (m.get("alternates") instanceof String s) p.alternates = s;
                if (m.get("maxTier") instanceof String s) p.maxTier = s;
                if (m.get("chosenAlternates") instanceof List<?> l)
                    for (Object o : l) if (o instanceof String s) p.chosenAlternates.add(s);
                if (m.get("avoid") instanceof List<?> l) {
                    p.avoid.clear();
                    for (Object o : l) if (o instanceof String s) p.avoid.add(s);
                }
                if (m.get("machines") instanceof String s) p.machines = s;
                if (m.get("layout") instanceof String s) p.layout = s;
                if (m.get("plan") instanceof String s) p.plan = s;
                if (m.get("shortfall") instanceof Map<?, ?> sm)
                    sm.forEach((k, v) -> { if (k instanceof String item && v instanceof String a) p.shortfall.put(item, a); });
            }
            return p;
        }

        void save() {
            try {
                Map<String, Object> s = Settings.read();
                s.put("params", toMap());
                Settings.write(s);
            } catch (IOException e) {
                // Not kept for next time; the solve still runs.
            }
        }

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("priority", priority);
            m.put("alternates", alternates);
            m.put("chosenAlternates", new ArrayList<Object>(chosenAlternates));
            m.put("maxTier", maxTier);
            m.put("avoid", new ArrayList<Object>(avoid));
            m.put("machines", machines);
            m.put("shortfall", new LinkedHashMap<String, Object>(shortfall));
            m.put("layout", layout);
            m.put("plan", plan);
            return m;
        }
    }
}
