package sfplus.addon;

import java.io.PrintWriter;
import java.io.StringWriter;
import javax.swing.JOptionPane;
import javax.swing.JScrollPane;
import javax.swing.JTextArea;

/** Shows add-on errors in a plain dialog so they never take Modeler down. */
final class ErrorReport {
    private ErrorReport() {}

    static void show(String title, Throwable t) {
        StringWriter sw = new StringWriter();
        t.printStackTrace(new PrintWriter(sw));
        t.printStackTrace();
        String text = sw.toString();
        if (text.length() > 6000) text = text.substring(0, 6000) + "...";
        JTextArea area = new JTextArea(title + "\n\n" + text, 18, 80);
        area.setEditable(false);
        JOptionPane.showMessageDialog(null, new JScrollPane(area), "Optimal Solve", JOptionPane.ERROR_MESSAGE);
    }
}
