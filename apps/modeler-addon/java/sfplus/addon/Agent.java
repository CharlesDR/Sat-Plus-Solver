package sfplus.addon;

import java.awt.AWTEvent;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Component;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.Toolkit;
import java.awt.event.ContainerEvent;
import java.awt.geom.Path2D;
import java.awt.image.BufferedImage;
import java.lang.instrument.Instrumentation;
import javax.swing.Icon;
import javax.swing.ImageIcon;
import javax.swing.JPanel;
import javax.swing.SwingUtilities;

/**
 * Add-on entry point, called by {@link Launcher} before Modeler starts (or by
 * {@code -javaagent}). It only listens for Swing components being added: each
 * time Modeler builds the canvas's top controls (the three-line menu and the
 * outpost's port columns) the add-on puts its own buttons below the output
 * port column at top right.
 */
public final class Agent {
    static final String TOOLTIP = "BagelSolve: Optimal Solve fills in this outpost's unmet demands with your last settings and plan (Alt+S)";
    static final String GEAR_TOOLTIP = "BagelSolve: Optimal Solve with all its settings and plans (Alt+O)";

    private Agent() {}

    public static void premain(String args, Instrumentation inst) {
        Toolkit.getDefaultToolkit().addAWTEventListener(Agent::onEvent, AWTEvent.CONTAINER_EVENT_MASK);
        Toolkit.getDefaultToolkit().addAWTEventListener(Agent::onWindow, AWTEvent.WINDOW_EVENT_MASK);
        java.awt.KeyboardFocusManager.getCurrentKeyboardFocusManager().addKeyEventDispatcher(Agent::shortcut);
    }

    private static void onEvent(AWTEvent event) {
        if (event.getID() != ContainerEvent.COMPONENT_ADDED) return;
        Component child = ((ContainerEvent) event).getChild();
        if (!(child instanceof JPanel bar) || !child.getClass().getName().equals(Bridge.TOP_BAR)) return;
        try {
            TopBarButton.install(bar);
        } catch (RuntimeException e) {
            // Never break Modeler's own screen; say what went wrong instead.
            SwingUtilities.invokeLater(() -> ErrorReport.show("Could not add the BagelSolve buttons", e));
        }
    }

    /** When Modeler's window first opens, bring it back onto a screen if it is mostly off them. */
    private static void onWindow(AWTEvent event) {
        if (event.getID() != java.awt.event.WindowEvent.WINDOW_OPENED) return;
        if (!(event.getSource() instanceof java.awt.Window w) || !w.getClass().getName().equals(Bridge.MAIN_FRAME)) return;
        try {
            WindowFit.apply(w);
        } catch (RuntimeException e) {
            e.printStackTrace(); // the window stays where Modeler put it
        }
    }

    /**
     * Alt+S solve, O all settings, B batch, L clean up; not while typing in a text box. Alt alone, so
     * AltGr (Ctrl+Alt) still types; Modeler binds only Ctrl, Cmd, Shift, Delete and Esc keys.
     */
    private static boolean shortcut(java.awt.event.KeyEvent e) {
        int any = java.awt.event.InputEvent.CTRL_DOWN_MASK | java.awt.event.InputEvent.SHIFT_DOWN_MASK
                | java.awt.event.InputEvent.ALT_DOWN_MASK | java.awt.event.InputEvent.META_DOWN_MASK;
        if (e.getID() != java.awt.event.KeyEvent.KEY_PRESSED || (e.getModifiersEx() & any) != java.awt.event.InputEvent.ALT_DOWN_MASK) return false;
        if (e.getComponent() instanceof javax.swing.text.JTextComponent) return false;
        Runnable action = switch (e.getKeyCode()) {
            case java.awt.event.KeyEvent.VK_S -> SolveAction::quick;
            case java.awt.event.KeyEvent.VK_O -> SolveAction::open;
            case java.awt.event.KeyEvent.VK_B -> BatchAction::openBatch;
            case java.awt.event.KeyEvent.VK_L -> BatchAction::openCleanup;
            default -> null;
        };
        if (action == null || Bridge.mainFrame() == null) return false;
        e.consume();
        SwingUtilities.invokeLater(action);
        return true;
    }

    /** A small gear: Optimal Solve's settings. */
    static Icon gearIcon(Icon like, Color fg) {
        int side = Math.max(14, (like != null ? Math.min(like.getIconWidth(), like.getIconHeight()) : 16) * 3 / 4);
        return glyph(side, side, fg, (g, s) -> {
            float c = s / 2f;
            float r = s * 0.27f;
            g.setStroke(new BasicStroke(s * 0.15f, BasicStroke.CAP_BUTT, BasicStroke.JOIN_MITER));
            for (int k = 0; k < 6; k++) {
                double a = Math.PI * k / 3;
                g.draw(new java.awt.geom.Line2D.Double(c + Math.cos(a) * r, c + Math.sin(a) * r,
                    c + Math.cos(a) * s * 0.47, c + Math.sin(a) * s * 0.47));
            }
            g.setStroke(new BasicStroke(s * 0.13f));
            g.draw(new java.awt.geom.Ellipse2D.Float(c - r, c - r, 2 * r, 2 * r));
        });
    }

    /** Two plus signs side by side: Add batch of parts. */
    static Icon batchIcon(Icon like, Color fg) {
        return glyph(like, fg, (g, s) -> {
            g.setStroke(new BasicStroke(Math.max(1.5f, s / 9f), BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
            for (float cx : new float[] {0.26f, 0.74f}) {
                float arm = 0.15f;
                g.draw(new java.awt.geom.Line2D.Float(s * (cx - arm), s * 0.5f, s * (cx + arm), s * 0.5f));
                g.draw(new java.awt.geom.Line2D.Float(s * cx, s * (0.5f - arm), s * cx, s * (0.5f + arm)));
            }
        });
    }

    /** One box feeding two, laid out in columns: Clean up layout. */
    static Icon tidyIcon(Icon like, Color fg) {
        return glyph(like, fg, (g, s) -> {
            g.setStroke(new BasicStroke(Math.max(1.2f, s / 12f), BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
            float bw = s * 0.26f;
            float bh = s * 0.2f;
            g.draw(new java.awt.geom.Rectangle2D.Float(s * 0.08f, s * 0.4f, bw, bh));
            g.draw(new java.awt.geom.Rectangle2D.Float(s * 0.66f, s * 0.12f, bw, bh));
            g.draw(new java.awt.geom.Rectangle2D.Float(s * 0.66f, s * 0.68f, bw, bh));
            Path2D p = new Path2D.Float();
            p.moveTo(s * 0.34, s * 0.5);
            p.lineTo(s * 0.5, s * 0.5);
            p.moveTo(s * 0.5, s * 0.22);
            p.lineTo(s * 0.5, s * 0.78);
            p.moveTo(s * 0.5, s * 0.22);
            p.lineTo(s * 0.66, s * 0.22);
            p.moveTo(s * 0.5, s * 0.78);
            p.lineTo(s * 0.66, s * 0.78);
            g.draw(p);
        });
    }

    private static Icon glyph(Icon like, Color fg, java.util.function.BiConsumer<Graphics2D, Float> draw) {
        return glyph(like != null ? like.getIconWidth() : 16, like != null ? like.getIconHeight() : 16, fg, draw);
    }

    private static Icon glyph(int w, int h, Color fg, java.util.function.BiConsumer<Graphics2D, Float> draw) {
        BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setColor(fg != null ? fg : Color.WHITE);
        draw.accept(g, (float) Math.min(w, h));
        g.dispose();
        return new ImageIcon(img);
    }

    /** A target-and-check glyph, the same size and colour as Modeler's own icons. */
    static Icon icon(Icon like, Color fg) {
        int w = like != null ? like.getIconWidth() : 16;
        int h = like != null ? like.getIconHeight() : 16;
        BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setColor(fg != null ? fg : Color.WHITE);
        float s = Math.min(w, h);
        g.setStroke(new BasicStroke(Math.max(1.5f, s / 9f), BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        float pad = s * 0.1f;
        g.drawOval(Math.round(pad), Math.round(pad), Math.round(s - 2 * pad), Math.round(s - 2 * pad));
        Path2D tick = new Path2D.Float();
        tick.moveTo(s * 0.30, s * 0.52);
        tick.lineTo(s * 0.45, s * 0.67);
        tick.lineTo(s * 0.71, s * 0.37);
        g.draw(tick);
        g.dispose();
        return new ImageIcon(img);
    }
}
