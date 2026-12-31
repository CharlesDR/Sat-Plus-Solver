package sfplus.addon;

import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.Component;
import java.awt.Dimension;
import java.awt.FlowLayout;
import java.awt.Font;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.GridLayout;
import java.awt.RenderingHints;
import java.awt.event.MouseAdapter;
import java.awt.event.MouseEvent;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Consumer;
import javax.swing.BorderFactory;
import javax.swing.JButton;
import javax.swing.JCheckBox;
import javax.swing.JComponent;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.JScrollPane;
import javax.swing.JTextField;
import javax.swing.event.DocumentEvent;
import javax.swing.event.DocumentListener;

/**
 * The Add batch of parts pop-up: every part in a tree of Tier, group and
 * part, with a tick at each level. Ticking a tier or group ticks the parts it
 * shows; a dash means some are ticked. The Include options hide parts (and
 * say how many); a hidden part is never added. Ticks are kept for next time.
 */
final class BatchTree {
    private static final int ROW = 21;
    private static final int WIDTH = 860;
    private static final int MACHINE_X = 340;
    private static final int RECIPE_X = 610;
    private static final int INDENT = 22;

    /** The pop-up's choices, kept for next time (the search and what is open only while it is open). */
    static final class Choice {
        boolean alts;
        boolean fluids;
        boolean packager;
        boolean intermediates;
        final Set<String> ticked = new LinkedHashSet<>();
        final Set<String> open = new HashSet<>();
        String search = "";

        static Choice load() {
            Map<String, Object> s = Settings.read();
            Choice c = new Choice();
            c.alts = Boolean.TRUE.equals(s.get("batchAlts"));
            c.fluids = Boolean.TRUE.equals(s.get("batchFluids"));
            c.packager = Boolean.TRUE.equals(s.get("batchPackager"));
            c.intermediates = Boolean.TRUE.equals(s.get("batchIntermediates"));
            if (s.get("batchTicked") instanceof List<?> l) for (Object o : l) if (o instanceof String id) c.ticked.add(id);
            return c;
        }

        void save() {
            try {
                Map<String, Object> s = Settings.read();
                s.remove("batchTier");
                s.remove("batchUnscored");
                s.put("batchAlts", alts);
                s.put("batchFluids", fluids);
                s.put("batchPackager", packager);
                s.put("batchIntermediates", intermediates);
                s.put("batchTicked", new ArrayList<Object>(ticked));
                Settings.write(s);
            } catch (IOException ignored) {
                // The choices are only a convenience; the batch works without them.
            }
        }

        /** The part as the batch would add it, or null when the Include options hide it. Mirrors chooseParts in src/batch.ts. */
        Map<Object, Object> pick(Map<?, ?> m) {
            if (Boolean.TRUE.equals(m.get("fluid")) && !fluids) return null;
            if (Boolean.TRUE.equals(m.get("intermediate")) && !intermediates) return null;
            Map<Object, Object> pick = new LinkedHashMap<>(m);
            if (Boolean.TRUE.equals(m.get("packager")) && !packager) {
                if (!(m.get("other") instanceof Map<?, ?> other)) return null;
                pick.remove("why");
                pick.putAll(other);
            }
            return pick;
        }
    }

    /** One part as the tree shows it. */
    private record Part(String id, String name, int tier, Map<Object, Object> pick) {
        boolean scored() { return Boolean.TRUE.equals(pick.get("scored")); }
    }

    /** A tier or group: the parts it shows now, and how many the Include options hide. */
    private static final class Node {
        final String key;
        final String name;
        final List<Node> kids = new ArrayList<>();
        final List<Part> parts = new ArrayList<>();
        int hidden;

        Node(String key, String name) {
            this.key = key;
            this.name = name;
        }

        List<Part> all() {
            List<Part> out = new ArrayList<>(parts);
            for (Node k : kids) out.addAll(k.all());
            return out;
        }

        int hiddenAll() {
            int h = hidden;
            for (Node k : kids) h += k.hiddenAll();
            return h;
        }
    }

    private final List<Object> tiers;
    private final Choice c;
    private final Set<String> madeHere;
    private final Consumer<List<Map<Object, Object>>> onAdd;
    private final JPanel rows;
    private final JLabel status;
    private final JLabel warning;
    private final JButton add;
    private final Color fg;
    private final Color muted;
    private final Color bg;

    private BatchTree(List<Object> tiers, Choice c, Set<String> madeHere, Consumer<List<Map<Object, Object>>> onAdd) {
        this.tiers = tiers;
        this.c = c;
        this.madeHere = madeHere;
        this.onAdd = onAdd;
        JLabel probe = Bridge.label("");
        fg = probe.getForeground();
        rows = Bridge.row(null);
        Color back = Bridge.panel().getBackground();
        bg = back != null ? back : new Color(0x26, 0x26, 0x26);
        muted = mix(fg, bg, 0.55);
        status = Bridge.label(" ");
        warning = Bridge.label(" ");
        warning.setForeground(BatchAction.WARN);
        add = Bridge.primary(Bridge.button("Add"));
    }

    /**
     * The pop-up. {@code tiers} is the batch table's list; {@code madeHere} the
     * parts the open outpost's machines already make; {@code onAdd} gets the
     * parts to add, each on the recipe shown.
     */
    static JPanel build(String title, List<Object> tiers, Choice c, Set<String> madeHere,
                        Consumer<List<Map<Object, Object>>> onAdd) {
        return new BatchTree(tiers, c, madeHere, onAdd).panel(title);
    }

    private JPanel panel(String title) {
        JPanel p = Bridge.panel();
        JPanel top = Bridge.row(new BorderLayout(24, 0));
        JPanel text = Bridge.row(new GridLayout(0, 1, 0, 2));
        JLabel head = Bridge.label("Add batch of parts: " + title);
        head.setFont(head.getFont().deriveFont(Font.BOLD));
        text.add(head);
        text.add(Bridge.label(" "));
        text.add(Bridge.label("Adds one full machine (Max 1) for each part you tick. They are not linked;"));
        text.add(Bridge.label("Clean up layout then arranges the whole outpost."));
        JPanel left = Bridge.row(new BorderLayout());
        left.add(text, BorderLayout.NORTH);
        top.add(left, BorderLayout.CENTER);
        JPanel opts = Bridge.row(new GridLayout(0, 1, 0, 2));
        JLabel inc = Bridge.label("Include");
        inc.setForeground(muted);
        opts.add(inc);
        opts.add(Bridge.checkRow("Alternate recipes", option(c.alts, v -> c.alts = v)));
        opts.add(Bridge.checkRow("Liquids and gases", option(c.fluids, v -> c.fluids = v)));
        opts.add(Bridge.checkRow("Packager recipes", option(c.packager, v -> c.packager = v)));
        opts.add(Bridge.checkRow("Intermediates", option(c.intermediates, v -> c.intermediates = v)));
        opts.setPreferredSize(new Dimension(250, opts.getPreferredSize().height));
        top.add(opts, BorderLayout.EAST);
        p.add(top);

        JPanel tools = Bridge.row(new FlowLayout(FlowLayout.LEFT, 0, 0));
        JButton all = Bridge.button("Select all");
        all.addActionListener(e -> {
            for (Part x : shown()) c.ticked.add(x.id());
            refresh();
        });
        JButton none = Bridge.button("Clear selections");
        none.addActionListener(e -> {
            c.ticked.clear();
            refresh();
        });
        tools.add(all);
        tools.add(gap(8));
        tools.add(none);
        tools.add(gap(24));
        tools.add(Bridge.label("Search  "));
        JTextField search = Bridge.textField();
        search.setColumns(18);
        search.getDocument().addDocumentListener(new DocumentListener() {
            private void apply() {
                c.search = search.getText().trim().toLowerCase(Locale.ROOT);
                refresh();
            }
            @Override public void insertUpdate(DocumentEvent e) { apply(); }
            @Override public void removeUpdate(DocumentEvent e) { apply(); }
            @Override public void changedUpdate(DocumentEvent e) { apply(); }
        });
        // Enter ticks the part that best matches and empties the box for the next one; Add still adds them all.
        search.addActionListener(e -> {
            String q = c.search;
            if (q.isEmpty()) return;
            List<Part> found = shown();
            Part best = found.stream().filter(x -> x.name().toLowerCase(Locale.ROOT).equals(q)).findFirst()
                .orElse(found.stream().filter(x -> x.name().toLowerCase(Locale.ROOT).startsWith(q)).findFirst()
                .orElse(found.isEmpty() ? null : found.get(0)));
            if (best == null) return;
            c.ticked.add(best.id());
            search.setText("");
            status.setText("Ticked " + best.name() + " (T" + best.tier() + "). " + status.getText());
        });
        p.addHierarchyListener(e -> {
            if ((e.getChangeFlags() & java.awt.event.HierarchyEvent.SHOWING_CHANGED) != 0 && p.isShowing())
                javax.swing.SwingUtilities.invokeLater(search::requestFocusInWindow);
        });
        tools.add(search);
        p.add(Bridge.label(" "));
        p.add(tools);

        JScrollPane scroll = new JScrollPane(rows);
        scroll.setBorder(BorderFactory.createLineBorder(muted));
        scroll.getViewport().setBackground(bg);
        scroll.getVerticalScrollBar().setUnitIncrement(ROW);
        scroll.getVerticalScrollBar().setUI(new DarkBar());
        scroll.getVerticalScrollBar().setPreferredSize(new Dimension(10, 0));
        scroll.setColumnHeaderView(header());
        scroll.getColumnHeader().setBackground(bg);
        scroll.setPreferredSize(new Dimension(WIDTH + 24, 26 + 20 * ROW));
        p.add(scroll);
        p.add(status);
        p.add(warning);
        p.add(Bridge.label(" "));
        JPanel buttons = Bridge.row(new GridLayout(1, 0, 8, 0));
        add.addActionListener(e -> {
            List<Map<Object, Object>> parts = new ArrayList<>();
            for (Part x : adding()) parts.add(x.pick());
            if (parts.isEmpty()) return;
            c.save();
            onAdd.accept(parts);
        });
        buttons.add(add);
        JButton close = Bridge.button("Close");
        close.addActionListener(e -> {
            c.save();
            Bridge.closePopup();
        });
        buttons.add(close);
        p.add(buttons);
        refresh();
        return p;
    }

    private JCheckBox option(boolean value, Consumer<Boolean> set) {
        JCheckBox box = Bridge.checkBox();
        box.setSelected(value);
        box.addItemListener(e -> {
            set.accept(box.isSelected());
            refresh();
        });
        return box;
    }

    private static Component gap(int w) {
        JPanel g = Bridge.row(null);
        g.setPreferredSize(new Dimension(w, 1));
        return g;
    }

    // ----- What the tree shows -----

    /** Tiers, then groups, with the parts the options and the search let through. */
    private List<Node> tree() {
        List<Node> out = new ArrayList<>();
        for (Object o : tiers) {
            if (!(o instanceof Map<?, ?> t)) continue;
            int tier = num(t.get("tier"));
            Node tn = new Node("T" + tier, "T" + tier);
            Map<String, Node> groups = new LinkedHashMap<>();
            for (Object q : list(t.get(c.alts ? "alts" : "basic"))) {
                if (!(q instanceof Map<?, ?> m)) continue;
                String name = str(m.get("part"));
                if (!c.search.isEmpty() && !name.toLowerCase(Locale.ROOT).contains(c.search)) continue;
                String g = str(m.get("group"));
                Node gn = groups.computeIfAbsent(g, k -> new Node(tn.key + "/" + k, k));
                Map<Object, Object> pick = c.pick(m);
                if (pick == null) gn.hidden++;
                else gn.parts.add(new Part(str(m.get("item")), name, tier, pick));
            }
            tn.kids.addAll(groups.values());
            if (!tn.kids.isEmpty()) out.add(tn);
        }
        return out;
    }

    private List<Part> shown() {
        List<Part> out = new ArrayList<>();
        for (Node n : tree()) out.addAll(n.all());
        return out;
    }

    /** The ticked parts the options let in, whatever the search shows. */
    private List<Part> adding() {
        List<Part> out = new ArrayList<>();
        String search = c.search;
        c.search = "";
        for (Part x : shown()) if (c.ticked.contains(x.id())) out.add(x);
        c.search = search;
        return out;
    }

    private void refresh() {
        rows.removeAll();
        int y = 0;
        boolean searching = !c.search.isEmpty();
        List<Node> tree = tree();
        for (Node t : tree) {
            boolean open = searching || c.open.contains(t.key);
            rows.add(parentRow(t, 0, open, true)).setBounds(0, y, WIDTH, ROW);
            y += ROW;
            if (!open) continue;
            for (Node g : t.kids) {
                boolean gOpen = searching || c.open.contains(g.key);
                rows.add(parentRow(g, 1, gOpen, false)).setBounds(0, y, WIDTH, ROW);
                y += ROW;
                if (!gOpen) continue;
                for (Part x : g.parts) {
                    rows.add(partRow(x)).setBounds(0, y, WIDTH, ROW);
                    y += ROW;
                }
            }
        }
        if (tree.isEmpty()) {
            JLabel none = Bridge.label(searching ? "No part matches \"" + c.search + "\"." : "No parts in this recipe data.");
            none.setForeground(muted);
            rows.add(none).setBounds(8, 0, WIDTH, ROW);
            y = ROW;
        }
        rows.setPreferredSize(new Dimension(WIDTH, y));
        rows.revalidate();
        rows.repaint();

        List<Part> adding = adding();
        TreeSet<Integer> from = new TreeSet<>();
        int unscored = 0;
        for (Part x : adding) {
            from.add(x.tier());
            if (!x.scored()) unscored++;
        }
        int n = adding.size();
        status.setText(n == 0
            ? "Tick the parts to add. Each part gets the recipe whose chain uses the least scarcity-weighted raws by its own tier."
            : n + " machine" + (n == 1 ? "" : "s") + " from " + tierList(from)
                + ". Each part gets the recipe whose chain uses the least scarcity-weighted raws by its own tier.");
        warning.setText(unscored == 0 ? " "
            : "* " + unscored + " ticked part" + (unscored == 1 ? " needs" : "s need") + " something from outside "
                + (unscored == 1 ? "its" : "their") + " tier (point at one to see what). They are added like the others.");
        add.setText("Add " + n + " machine" + (n == 1 ? "" : "s"));
        add.setEnabled(n > 0);
    }

    private static String tierList(TreeSet<Integer> tiers) {
        List<String> names = new ArrayList<>();
        for (int t : tiers) names.add("T" + t);
        if (names.size() <= 1) return String.join("", names);
        return String.join(", ", names.subList(0, names.size() - 1)) + " and " + names.get(names.size() - 1);
    }

    // ----- Rows -----

    private JPanel header() {
        JPanel h = Bridge.row(null);
        h.setPreferredSize(new Dimension(WIDTH, ROW + 4));
        String[] cols = {"Part", "Machine", "Recipe"};
        int[] xs = {8, MACHINE_X, RECIPE_X};
        for (int k = 0; k < 3; k++) {
            JLabel l = Bridge.label(cols[k]);
            l.setForeground(muted);
            h.add(l).setBounds(xs[k], 2, 240, ROW);
        }
        return h;
    }

    private JPanel parentRow(Node n, int depth, boolean open, boolean tier) {
        JPanel r = Bridge.row(null);
        List<Part> parts = n.all();
        int ticked = 0;
        for (Part x : parts) if (c.ticked.contains(x.id())) ticked++;
        int state = parts.isEmpty() || ticked == 0 ? 0 : ticked == parts.size() ? 2 : 1;
        int x0 = 6 + depth * INDENT;
        Arrow arrow = new Arrow(open);
        r.add(arrow).setBounds(x0, 4, 13, 13);
        Box box = new Box(state, !parts.isEmpty());
        r.add(box).setBounds(x0 + 16, 4, 13, 13);
        JLabel name = Bridge.label(n.name);
        if (tier) name.setFont(name.getFont().deriveFont(Font.BOLD));
        r.add(name).setBounds(x0 + 36, 0, name.getPreferredSize().width, ROW);
        int hidden = n.hiddenAll();
        String count = (ticked == 0 ? parts.size() + " part" + (parts.size() == 1 ? "" : "s")
            : ticked + " of " + parts.size() + " ticked") + (hidden > 0 ? ", " + hidden + " hidden" : "");
        JLabel cnt = Bridge.label(count);
        cnt.setForeground(muted);
        r.add(cnt).setBounds(x0 + 44 + name.getPreferredSize().width, 0, 260, ROW);
        Runnable toggleOpen = () -> {
            if (!c.open.remove(n.key)) c.open.add(n.key);
            refresh();
        };
        Runnable toggleTick = () -> {
            if (parts.isEmpty()) return;
            if (state == 2) for (Part x : parts) c.ticked.remove(x.id());
            else for (Part x : parts) c.ticked.add(x.id());
            refresh();
        };
        onClick(arrow, toggleOpen);
        onClick(name, toggleOpen);
        onClick(cnt, toggleOpen);
        onClick(box, toggleTick);
        return r;
    }

    private JPanel partRow(Part x) {
        JPanel r = Bridge.row(null);
        int x0 = 6 + 2 * INDENT + 16;
        boolean on = c.ticked.contains(x.id());
        Box box = new Box(on ? 2 : 0, true);
        r.add(box).setBounds(x0, 4, 13, 13);
        boolean scored = x.scored();
        JLabel name = Bridge.label(x.name() + (scored ? "" : " *"));
        if (!scored) {
            name.setForeground(BatchAction.WARN);
            name.setToolTipText(capital(str(x.pick().get("why"))));
        }
        r.add(name).setBounds(x0 + 20, 0, name.getPreferredSize().width, ROW);
        if (madeHere.contains(x.name())) {
            JLabel here = Bridge.label("already here");
            here.setForeground(muted);
            here.setToolTipText("A machine in this outpost already makes " + x.name() + ". You can still add one.");
            r.add(here).setBounds(x0 + 28 + name.getPreferredSize().width, 0, MACHINE_X - x0 - 30 - name.getPreferredSize().width, ROW);
        }
        JLabel machine = Bridge.label(str(x.pick().get("machine")));
        machine.setToolTipText(machine.getText());
        r.add(machine).setBounds(MACHINE_X, 0, RECIPE_X - MACHINE_X - 12, ROW);
        JLabel recipe = Bridge.label(str(x.pick().get("recipe")) + (Boolean.TRUE.equals(x.pick().get("alt")) ? " (alt)" : ""));
        r.add(recipe).setBounds(RECIPE_X, 0, WIDTH - RECIPE_X, ROW);
        Runnable toggle = () -> {
            if (!c.ticked.remove(x.id())) c.ticked.add(x.id());
            refresh();
        };
        onClick(box, toggle);
        onClick(name, toggle);
        return r;
    }

    private static void onClick(JComponent k, Runnable action) {
        k.addMouseListener(new MouseAdapter() {
            @Override public void mouseClicked(MouseEvent e) { action.run(); }
        });
    }

    /** A tick box: 0 empty, 1 some ticked (a dash), 2 ticked. */
    private final class Box extends JComponent {
        private static final long serialVersionUID = 1L;
        private final int state;
        private final boolean enabled;

        Box(int state, boolean enabled) {
            this.state = state;
            this.enabled = enabled;
        }

        @Override protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            int s = Math.min(getWidth(), getHeight()) - 1;
            Color edge = enabled ? fg : muted;
            if (state == 2) {
                g.setColor(edge);
                g.fillRoundRect(0, 0, s, s, 3, 3);
                g.setColor(bg);
                g.setStroke(new java.awt.BasicStroke(2f));
                g.drawPolyline(new int[] {3, 5, 10}, new int[] {6, 9, 3}, 3);
            } else if (state == 1) {
                g.setColor(muted);
                g.fillRoundRect(0, 0, s, s, 3, 3);
                g.setColor(fg);
                g.fillRect(3, s / 2 - 1, s - 5, 2);
            } else {
                g.setColor(edge);
                g.setStroke(new java.awt.BasicStroke(1.4f));
                g.drawRoundRect(1, 1, s - 2, s - 2, 3, 3);
            }
            g.dispose();
        }
    }

    /** A plain scroll bar in the pop-up's colours (Swing's own is light). */
    private final class DarkBar extends javax.swing.plaf.basic.BasicScrollBarUI {
        @Override protected void configureScrollBarColors() {
            thumbColor = mix(fg, bg, 0.35);
            trackColor = bg;
        }

        @Override protected JButton createDecreaseButton(int orientation) { return noButton(); }

        @Override protected JButton createIncreaseButton(int orientation) { return noButton(); }

        private JButton noButton() {
            JButton b = new JButton();
            b.setPreferredSize(new Dimension(0, 0));
            return b;
        }

        @Override protected void paintThumb(Graphics g0, JComponent c, java.awt.Rectangle r) {
            if (r.isEmpty()) return;
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(thumbColor);
            g.fillRoundRect(r.x + 1, r.y + 1, r.width - 2, r.height - 2, 8, 8);
            g.dispose();
        }
    }

    /** The open or closed arrow of a tier or group. */
    private final class Arrow extends JComponent {
        private static final long serialVersionUID = 1L;
        private final boolean open;

        Arrow(boolean open) { this.open = open; }

        @Override protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(mix(fg, bg, 0.75));
            if (open) g.fillPolygon(new int[] {1, 11, 6}, new int[] {3, 3, 10}, 3);
            else g.fillPolygon(new int[] {3, 3, 10}, new int[] {1, 11, 6}, 3);
            g.dispose();
        }
    }

    private static Color mix(Color a, Color b, double t) {
        return new Color(
            (int) Math.round(a.getRed() * t + b.getRed() * (1 - t)),
            (int) Math.round(a.getGreen() * t + b.getGreen() * (1 - t)),
            (int) Math.round(a.getBlue() * t + b.getBlue() * (1 - t)));
    }

    private static String capital(String s) { return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1); }

    private static List<Object> list(Object o) { return o instanceof List<?> l ? new ArrayList<>(l) : List.of(); }

    private static String str(Object o) { return o == null ? "" : o.toString(); }

    private static int num(Object o) {
        if (o instanceof Json.Num n) return n.intValue();
        if (o instanceof Number n) return n.intValue();
        return -1;
    }
}
