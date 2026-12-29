package sfplus.addon;

/**
 * Main class of optimal-solver.jar. The launcher config points app.mainjar at
 * this jar instead of satisfactory_modeler.jar; it installs the add-on and then
 * starts Modeler exactly as Modeler's own launcher does. Both Modeler jars stay
 * untouched and are reached through this jar's Class-Path.
 */
public final class Launcher {
    private Launcher() {}

    public static void main(String[] args) throws Exception {
        try {
            DataVersions.applyAtStartup();
        } catch (Exception e) {
            ErrorReport.show("Could not switch Modeler's recipe data; it starts with the data it had", e);
        }
        Agent.premain(null, null);
        String dump = System.getProperty("optimalsolve.dump");
        if (dump != null) {
            // Testing aid: write what Modeler calculated once it has settled.
            javax.swing.Timer t = new javax.swing.Timer(Integer.getInteger("optimalsolve.dumpDelay", 12000), e -> {
                try {
                    java.nio.file.Files.writeString(java.nio.file.Path.of(dump), Json.write(State.read()));
                } catch (Exception ex) {
                    ex.printStackTrace();
                }
            });
            t.setRepeats(false);
            t.start();
        }
        Class.forName("satisfactory.modeler.SatisfactoryModeler")
            .getMethod("main", String[].class)
            .invoke(null, (Object) args);
    }
}
