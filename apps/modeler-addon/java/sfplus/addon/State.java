package sfplus.addon;

import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * What Modeler's own calculator worked out, read from its live model: each
 * node's machine count and, for every input and output, the part, the rate
 * per machine and the flow. Node indexes match the exported save's Data list.
 * Values are Modeler's exact fractions as text ("15/2"), or null where
 * Modeler shows "?".
 */
final class State {
    private static final String CONTROLLER_BASE = "satisfactory.modeler.b";
    private static final String NODE = "satisfactory.modeler.a.c";
    private static final String CONNECTOR = "satisfactory.modeler.a.d";

    private State() {}

    /** Must run on the Swing thread, after Modeler has finished calculating. */
    static Map<String, Object> read() {
        Object controller = Bridge.controller();
        List<?> nodes = (List<?>) field(controller, CONTROLLER_BASE, "d");
        Checks checks = Checks.of(controller);
        Map<Object, Integer> index = new IdentityHashMap<>();
        for (int i = 0; i < nodes.size(); i++) index.put(nodes.get(i), i);
        List<Object> out = new ArrayList<>(nodes.size());
        for (int i = 0; i < nodes.size(); i++) {
            Object n = nodes.get(i);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("i", i);
            Object count = call(n, "o");
            m.put("count", text(count));
            m.put("limit", text(call(n, "n")));
            String flag = checks.flag(count, call(n, "l"));
            if (flag != null) m.put("flag", flag);
            Object parent = field(n, NODE, "d");
            if (parent != null && index.containsKey(parent)) m.put("parent", index.get(parent));
            m.put("in", connectors(field(n, NODE, "f")));
            m.put("out", connectors(field(n, NODE, "g")));
            out.add(m);
        }
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("modeler", Bridge.modelerVersion());
        state.put("nodes", out);
        return state;
    }

    /**
     * Modeler's own warnings for a count against its limit, the checks its
     * canvas colours nodes by: "invalid" (negative, or over its Max),
     * "mismatch" (a Max that the balances overrule), "?" (not worked out).
     */
    private record Checks(Object checker, Method invalid, Method mismatch) {
        static Checks of(Object controller) {
            try {
                Object checker = field(controller, CONTROLLER_BASE, "h");
                Class<?> fraction = Bridge.cls("satisfactory.a.b");
                Class<?> t = Bridge.cls("satisfactory.modeler.gui.t");
                return new Checks(checker, t.getMethod("a", fraction, fraction), t.getMethod("b", fraction, fraction));
            } catch (NoSuchMethodException | RuntimeException e) {
                return new Checks(null, null, null);
            }
        }

        String flag(Object count, Object limit) {
            if (count == null) return null;
            if ("?".equals(count.toString())) return "?";
            if (checker == null) return null;
            try {
                if (Boolean.TRUE.equals(invalid.invoke(checker, count, limit))) return "invalid";
                if (Boolean.TRUE.equals(mismatch.invoke(checker, count, limit))) return "mismatch";
            } catch (ReflectiveOperationException e) {
                return null;
            }
            return null;
        }
    }

    private static List<Object> connectors(Object array) {
        List<Object> list = new ArrayList<>();
        if (array == null) return list;
        for (int k = 0; k < Array.getLength(array); k++) {
            Object d = Array.get(array, k);
            Map<String, Object> c = new LinkedHashMap<>();
            Object part = field(d, CONNECTOR, "e");
            c.put("part", part == null ? null : call(part, "a"));
            c.put("rate", text(call(d, "d")));
            c.put("flow", text(call(d, "a")));
            c.put("links", Array.getLength(field(d, CONNECTOR, "a")));
            list.add(c);
        }
        return list;
    }

    private static String text(Object fraction) {
        if (fraction == null) return null;
        String s = fraction.toString();
        return "?".equals(s) ? null : s;
    }

    /** A field by the class that declares it, since obfuscated subclasses reuse names. */
    private static Object field(Object owner, String declaringClass, String name) {
        try {
            Field f = Bridge.cls(declaringClass).getDeclaredField(name);
            f.setAccessible(true);
            return f.get(owner);
        } catch (NoSuchFieldException | IllegalAccessException e) {
            throw new IllegalStateException("No field " + declaringClass + "." + name, e);
        }
    }

    private static Object call(Object owner, String name) {
        for (Class<?> k = owner.getClass(); k != null; k = k.getSuperclass()) {
            try {
                Method m = k.getDeclaredMethod(name);
                m.setAccessible(true);
                return m.invoke(owner);
            } catch (NoSuchMethodException e) {
                // try the superclass
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException(e);
            }
        }
        for (Class<?> i : owner.getClass().getInterfaces()) {
            try {
                Method m = i.getMethod(name);
                return m.invoke(owner);
            } catch (ReflectiveOperationException e) {
                // not on this interface
            }
        }
        throw new IllegalStateException("No method " + name + "() on " + owner.getClass().getName());
    }
}
