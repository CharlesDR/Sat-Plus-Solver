package sfplus.addon;

import java.awt.Component;
import java.awt.Container;
import java.awt.Frame;
import java.awt.event.ActionEvent;
import java.awt.event.ActionListener;
import java.awt.event.KeyEvent;
import java.io.File;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import javax.swing.AbstractAction;
import javax.swing.Icon;
import javax.swing.InputMap;
import javax.swing.JButton;
import javax.swing.JCheckBox;
import javax.swing.JComponent;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.JTextField;
import javax.swing.KeyStroke;

/**
 * Everything the add-on knows about Modeler's internals, in one place.
 * Modeler V1.8.0 is obfuscated, so classes are found by their (stable for
 * that build) names and fields by their type. Only Modeler's own public
 * operations are called: export to file, undoable import from file, and its
 * widget and pop-up helpers. Nothing in modeler.jar is changed.
 */
final class Bridge {
    static final String EXPECTED_VERSION = "1.8.0";

    static final String MAIN_FRAME = "satisfactory.modeler.gui.Modeler";
    static final String CONTROLLER = "satisfactory.modeler.k";
    static final String TOP_BAR = "satisfactory.modeler.gui.l";
    static final String PORT_COLUMN = "satisfactory.modeler.gui.b.n";
    static final String POPUPS = "a.a.c";
    static final String WIDGETS = "satisfactory.modeler.gui.e.v";
    static final String VERSION = "satisfactory.modeler.L";

    private Bridge() {}

    static Class<?> cls(String name) {
        try {
            return Class.forName(name, false, ClassLoader.getSystemClassLoader());
        } catch (ClassNotFoundException e) {
            throw new IllegalStateException("Modeler class not found: " + name, e);
        }
    }

    /** Modeler's version string, e.g. "1.8.0", or null if it can't be read. */
    static String modelerVersion() {
        try {
            for (Field f : cls(VERSION).getDeclaredFields()) {
                if (f.getType() == String.class && java.lang.reflect.Modifier.isStatic(f.getModifiers())) {
                    f.setAccessible(true);
                    Object v = f.get(null);
                    if (v instanceof String s) return s;
                }
            }
        } catch (ReflectiveOperationException | RuntimeException e) {
            return null;
        }
        return null;
    }

    static Frame mainFrame() {
        Class<?> c = cls(MAIN_FRAME);
        for (Frame f : Frame.getFrames()) if (c.isInstance(f) && f.isDisplayable()) return f;
        throw new IllegalStateException("Modeler window not found");
    }

    /**
     * The outpost canvas in pixels (Modeler's layered pane beside the summary panel),
     * or the window less the summary panel if it isn't found.
     */
    static java.awt.Dimension canvasSize() {
        Frame frame = mainFrame();
        Component canvas = find(frame, cls("satisfactory.modeler.gui.a.j"));
        if (canvas != null && canvas.getWidth() > 0 && canvas.getHeight() > 0) return canvas.getSize();
        return new java.awt.Dimension(Math.max(800, frame.getWidth() - 430), Math.max(600, frame.getHeight() - 60));
    }

    private static Component find(java.awt.Container parent, Class<?> type) {
        for (Component c : parent.getComponents()) {
            if (type.isInstance(c)) return c;
            if (c instanceof java.awt.Container k) {
                Component found = find(k, type);
                if (found != null) return found;
            }
        }
        return null;
    }

    private static Object fieldOfType(Object owner, Class<?> type) {
        for (Class<?> k = owner.getClass(); k != null; k = k.getSuperclass()) {
            for (Field f : k.getDeclaredFields()) {
                if (f.getType() == type) {
                    try {
                        f.setAccessible(true);
                        return f.get(owner);
                    } catch (IllegalAccessException e) {
                        throw new IllegalStateException(e);
                    }
                }
            }
        }
        throw new IllegalStateException("No " + type.getName() + " field in " + owner.getClass().getName());
    }

    static Object controller() { return fieldOfType(mainFrame(), cls(CONTROLLER)); }

    static Object popups() { return fieldOfType(mainFrame(), cls(POPUPS)); }

    /** Writes the whole current model to a .sfmd file, the same as Modeler's Export. */
    static void exportTo(File file) {
        invoke(controller(), "b", new Class<?>[] {File.class}, file);
    }

    /**
     * Loads a .sfmd file in place of the current model, the same as Modeler's
     * Import File: Modeler saves a backup first and the change can be undone.
     */
    static boolean importFrom(File file) {
        Object r = invoke(controller(), "a", new Class<?>[] {File.class}, file);
        return Boolean.TRUE.equals(r);
    }

    /** Modeler's Undo (Ctrl+Z). */
    static void undo() {
        invoke(controller(), "m", new Class<?>[0]);
    }

    /** Shows a panel in Modeler's own centred pop-up style. */
    static void showPopup(Component panel) {
        if (panel instanceof JComponent j) keys(j);
        invoke(popups(), "a", new Class<?>[] {Component.class, boolean.class}, panel, false);
    }

    /** Marks the button Enter presses in its pop-up. */
    static JButton primary(JButton b) {
        b.putClientProperty(PRIMARY, Boolean.TRUE);
        return b;
    }

    private static final String PRIMARY = "bagelsolve.primary";

    /** Esc closes the pop-up; Enter presses its primary button. A text box keeps Enter for itself. */
    private static void keys(JComponent p) {
        InputMap in = p.getInputMap(JComponent.WHEN_IN_FOCUSED_WINDOW);
        in.put(KeyStroke.getKeyStroke(KeyEvent.VK_ESCAPE, 0), "bagelsolve.close");
        in.put(KeyStroke.getKeyStroke(KeyEvent.VK_ENTER, 0), "bagelsolve.primary");
        p.getActionMap().put("bagelsolve.close", new AbstractAction() {
            @Override public void actionPerformed(ActionEvent e) { if (p.isShowing()) closePopup(); }
        });
        p.getActionMap().put("bagelsolve.primary", new AbstractAction() {
            @Override public void actionPerformed(ActionEvent e) {
                JButton b = primaryIn(p);
                if (p.isShowing() && b != null && b.isEnabled() && b.isShowing()) b.doClick();
            }
        });
    }

    private static JButton primaryIn(Container c) {
        for (Component k : c.getComponents()) {
            if (k instanceof JButton b && Boolean.TRUE.equals(b.getClientProperty(PRIMARY))) return b;
            if (k instanceof Container kc) {
                JButton b = primaryIn(kc);
                if (b != null) return b;
            }
        }
        return null;
    }

    /** Closes the top-most Modeler pop-up. */
    static void closePopup() {
        invoke(popups(), "b", new Class<?>[0]);
    }

    static ActionListener popupCloser() { return (ActionListener) popups(); }

    // Modeler's widget factory, so the add-on looks like the rest of the app.

    /** An icon-only button, as Modeler's top-bar buttons are made. */
    static JButton iconButton(Icon icon) {
        return (JButton) invoke(null, cls(WIDGETS), "b", new Class<?>[] {Icon.class}, icon);
    }

    static JButton button(String text) {
        return (JButton) invoke(null, cls(WIDGETS), "d", new Class<?>[] {String.class}, text);
    }

    static JPanel panel() {
        return (JPanel) invoke(null, cls(WIDGETS), "d", new Class<?>[0]);
    }

    /**
     * Modeler's own dropdown (the one its Settings use for the calculator).
     * Items show their toString(); {@code onPick} runs when the user picks one.
     */
    static <T> JPanel dropdown(java.util.Collection<T> items, T selected, java.util.function.Consumer<T> onPick) {
        try {
            Object settings = staticFree(controller(), "satisfactory.modeler.b", "a");
            Class<?> dd = cls("satisfactory.modeler.gui.e.e");
            java.lang.reflect.Constructor<?> k = dd.getDeclaredConstructor(cls("satisfactory.modeler.i"), java.util.Collection.class, java.util.function.Consumer.class);
            k.setAccessible(true);
            @SuppressWarnings("unchecked")
            java.util.function.Consumer<Object> pick = o -> onPick.accept((T) o);
            JPanel panel = (JPanel) k.newInstance(settings, items, pick);
            invoke(panel, dd, "a", new Class<?>[] {cls(POPUPS)}, popups());
            invoke(panel, dd, "b", new Class<?>[] {Object.class}, selected);
            return panel;
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("Modeler dropdown not available", e);
        }
    }

    private static Object staticFree(Object owner, String declaringClass, String name) {
        try {
            Field f = cls(declaringClass).getDeclaredField(name);
            f.setAccessible(true);
            return f.get(owner);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    /** A plain row panel in Modeler's style with the given layout. */
    static JPanel row(java.awt.LayoutManager layout) {
        return (JPanel) invoke(null, cls(WIDGETS), "a", new Class<?>[] {java.awt.LayoutManager.class}, layout);
    }

    static JLabel label(String text) {
        return (JLabel) invoke(null, cls(WIDGETS), "c", new Class<?>[] {String.class}, text);
    }

    static JCheckBox checkBox() {
        return (JCheckBox) invoke(null, cls(WIDGETS), "a", new Class<?>[0]);
    }

    /** A check box with its label, laid out as Modeler's settings rows. */
    static JButton checkRow(String text, JCheckBox box) {
        return (JButton) invoke(null, cls(WIDGETS), "a", new Class<?>[] {String.class, JCheckBox.class}, text, box);
    }

    static JTextField textField() {
        return (JTextField) invoke(null, cls(WIDGETS), "b", new Class<?>[0]);
    }

    private static Object invoke(Object target, String name, Class<?>[] types, Object... args) {
        return invoke(target, target.getClass(), name, types, args);
    }

    private static Object invoke(Object target, Class<?> start, String name, Class<?>[] types, Object... args) {
        for (Class<?> k = start; k != null; k = k.getSuperclass()) {
            try {
                Method m = k.getDeclaredMethod(name, types);
                m.setAccessible(true);
                return m.invoke(target, args);
            } catch (NoSuchMethodException e) {
                // try the superclass
            } catch (java.lang.reflect.InvocationTargetException e) {
                Throwable c = e.getCause();
                if (c instanceof RuntimeException re) throw re;
                throw new IllegalStateException(c);
            } catch (IllegalAccessException e) {
                throw new IllegalStateException(e);
            }
        }
        throw new IllegalStateException("Modeler method not found: " + start.getName() + "." + name);
    }
}
