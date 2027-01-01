package sfplus.addon;

import java.awt.GraphicsConfiguration;
import java.awt.GraphicsEnvironment;
import java.awt.Insets;
import java.awt.Rectangle;
import java.awt.Toolkit;
import java.awt.Window;
import java.util.ArrayList;
import java.util.List;

/**
 * Brings Modeler's window back onto a screen when it opens mostly off the screens connected now.
 * Modeler restores the bounds it saved in settings.json, and that file can come from a PC with a
 * monitor this one doesn't have (a negative x is a monitor on the left). Modeler's own check leaves
 * only a 200 px strip showing. A window at least half on the screens is left where it is, so a
 * position that is fine stays untouched; Modeler records the corrected bounds and saves them on close.
 */
final class WindowFit {
    private WindowFit() {}

    /** Moves the window onto the main screen if less than half of it is on a connected screen. */
    static void apply(Window w) {
        GraphicsEnvironment env = GraphicsEnvironment.getLocalGraphicsEnvironment();
        List<Rectangle> screens = new ArrayList<>();
        for (var device : env.getScreenDevices()) screens.add(usable(device.getDefaultConfiguration()));
        Rectangle main = usable(env.getDefaultScreenDevice().getDefaultConfiguration());
        Rectangle fixed = fit(w.getBounds(), screens, main);
        if (fixed != null) w.setBounds(fixed);
    }

    /**
     * The bounds to move to, or null to stay. Shown means at least half the window's area is on the
     * screens; otherwise it goes to the middle of the main screen, shrunk to fit.
     */
    static Rectangle fit(Rectangle window, List<Rectangle> screens, Rectangle main) {
        long area = (long) window.width * window.height;
        long shown = 0;
        for (Rectangle s : screens) {
            Rectangle part = s.intersection(window);
            if (!part.isEmpty()) shown += (long) part.width * part.height;
        }
        if (area > 0 && shown * 2 >= area) return null;
        int width = Math.min(Math.max(window.width, 200), main.width);
        int height = Math.min(Math.max(window.height, 100), main.height);
        return new Rectangle(main.x + (main.width - width) / 2, main.y + (main.height - height) / 2, width, height);
    }

    /** A screen without its taskbar. */
    private static Rectangle usable(GraphicsConfiguration gc) {
        Rectangle b = gc.getBounds();
        Insets in = Toolkit.getDefaultToolkit().getScreenInsets(gc);
        return new Rectangle(b.x + in.left, b.y + in.top, b.width - in.left - in.right, b.height - in.top - in.bottom);
    }
}
