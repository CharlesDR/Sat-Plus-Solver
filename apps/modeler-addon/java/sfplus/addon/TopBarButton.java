package sfplus.addon;

import java.awt.Component;
import java.awt.Container;
import java.awt.Dimension;
import java.awt.LayoutManager;
import java.awt.Rectangle;
import java.util.List;
import javax.swing.AbstractButton;
import javax.swing.BorderFactory;
import javax.swing.JButton;
import javax.swing.JPanel;
import javax.swing.SwingUtilities;

/**
 * The add-on's buttons on Modeler's canvas, stacked below the output-port
 * column at top right (below its + when the outpost has no output ports), or
 * below the three-line menu at the top level: Optimal Solve, Add batch of
 * parts, Clean up layout. Modeler positions its top controls in its own
 * layout; the add-on wraps that layout and places its buttons after it.
 */
final class TopBarButton {
    private TopBarButton() {}

    static void install(JPanel bar) {
        if (bar.getLayout() instanceof Wrapped) return;
        AbstractButton menu = firstButton(bar);
        javax.swing.Icon like = menu != null ? menu.getIcon() : null;
        java.awt.Color fg = Bridge.label(" ").getForeground();
        JButton gear = button(bar, Agent.gearIcon(like, fg), Agent.GEAR_TOOLTIP, SolveAction::open);
        List<JButton> buttons = List.of(
            button(bar, Agent.icon(like, fg), Agent.TOOLTIP, SolveAction::quick),
            button(bar, Agent.batchIcon(like, fg), BatchAction.BATCH_TOOLTIP, BatchAction::openBatch),
            button(bar, Agent.tidyIcon(like, fg), BatchAction.CLEANUP_TOOLTIP, BatchAction::openCleanup));
        bar.setLayout(new Wrapped(bar.getLayout(), buttons, gear));
    }

    private static JButton button(JPanel bar, javax.swing.Icon icon, String tooltip, Runnable action) {
        JButton b = Bridge.iconButton(icon);
        b.setToolTipText(tooltip);
        b.setBorder(BorderFactory.createLineBorder(lineColour(bar), 2));
        b.setOpaque(true);
        b.setBackground(portColumnBackground(bar, b.getBackground()));
        b.setSize(b.getPreferredSize());
        b.addActionListener(e -> SwingUtilities.invokeLater(action));
        bar.add(b);
        return b;
    }

    private static AbstractButton firstButton(Container bar) {
        for (Component c : bar.getComponents()) if (c instanceof AbstractButton a) return a;
        return null;
    }

    private static Component portColumn(Container bar, boolean right) {
        Component best = null;
        for (Component c : bar.getComponents()) {
            if (!c.getClass().getName().equals(Bridge.PORT_COLUMN)) continue;
            if (best == null || (right ? c.getX() > best.getX() : c.getX() < best.getX())) best = c;
        }
        return best;
    }

    private static java.awt.Color lineColour(Container bar) {
        for (Component c : bar.getComponents()) {
            if (c.getClass().getName().equals(Bridge.PORT_COLUMN) && c instanceof JPanel p
                && p.getBorder() instanceof javax.swing.border.LineBorder lb) return lb.getLineColor();
        }
        return new java.awt.Color(0x8a, 0x8a, 0x8a);
    }

    private static java.awt.Color portColumnBackground(Container bar, java.awt.Color fallback) {
        for (Component c : bar.getComponents()) {
            if (c.getClass().getName().equals(Bridge.PORT_COLUMN)) return c.getBackground();
        }
        return fallback;
    }

    /** Modeler's top-bar layout, then the add-on's buttons stacked under the right-hand port column. */
    /** The gear sits left of the first button, half its size. */
    private record Wrapped(LayoutManager inner, List<JButton> buttons, JButton gear) implements LayoutManager {
        @Override public void layoutContainer(Container c) {
            inner.layoutContainer(c);
            Component under = portColumn(c, true);
            if (under == null) under = firstButton(c);
            Dimension d = buttons.get(0).getPreferredSize();
            if (under != null && under.getClass().getName().equals(Bridge.PORT_COLUMN)) {
                int side = Math.max(d.width, under.getWidth());
                d = new Dimension(side, Math.max(d.height, side));
            }
            int gap = Math.max(4, under != null ? Math.min(under.getY(), 8) : 4);
            Rectangle r = under != null ? under.getBounds() : new Rectangle(c.getWidth() - d.width - gap, 0, d.width, 0);
            int y = r.y + r.height;
            for (JButton b : buttons) {
                y += gap;
                b.setBounds(r.x + r.width - d.width, y, d.width, d.height);
                if (b == buttons.get(0)) {
                    int g = Math.max(18, d.height * 2 / 3);
                    gear.setBounds(r.x + r.width - d.width - gap - g, y + (d.height - g) / 2, g, g);
                }
                y += d.height;
            }
        }
        @Override public void addLayoutComponent(String name, Component comp) { inner.addLayoutComponent(name, comp); }
        @Override public void removeLayoutComponent(Component comp) { inner.removeLayoutComponent(comp); }
        @Override public Dimension preferredLayoutSize(Container c) { return inner.preferredLayoutSize(c); }
        @Override public Dimension minimumLayoutSize(Container c) { return inner.minimumLayoutSize(c); }
    }
}
