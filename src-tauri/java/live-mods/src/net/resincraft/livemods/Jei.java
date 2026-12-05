package net.resincraft.livemods;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Deque;
import java.util.IdentityHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * JEI gathers every mod's plugin once, as it's made at the start, and keeps that list for each time it starts again
 * (a resource or recipe reload). A mod added live after that brings plugins JEI never saw: they're made here and put in
 * that kept list, so the reload that follows the add starts JEI with them, as if the mod had been there from the start.
 * Without JEI in the game, nothing happens.
 */
final class Jei {
    private Jei() {}

    /** What restarts JEI on Forge (its start observer), when plugins were added and JEI wasn't restarted since. */
    private static Object pending;

    /**
     * Restarts JEI with the plugins added, where nothing else will: Forge's JEI restarts on a world data reload, not
     * on a resource reload (NeoForge's and Fabric's do). Run once the resource reload is over.
     */
    /** A world data reload is coming, which restarts JEI by itself. */
    static void forget() {
        pending = null;
    }

    static void restart() {
        Object observer = pending;
        pending = null;
        if (observer == null) return;
        try {
            Neo.call(observer, "restart");
            System.out.println("[ResinCraft] live mods: JEI restarted");
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: JEI not restarted (" + e + ")");
        }
    }

    /** For the launcher's checks: every ingredient the running JEI lists, by its id, sorted, one a line, to `path`. */
    static String dump(ClassLoader cl, String path) throws Exception {
        Class<?> internal = Class.forName("mezz.jei.common.Internal", true, cl);
        Class<?> managerType = Class.forName("mezz.jei.api.runtime.IIngredientManager", true, cl);
        Class<?> typeType = Class.forName("mezz.jei.api.ingredients.IIngredientType", true, cl);
        Class<?> helperType = Class.forName("mezz.jei.api.ingredients.IIngredientHelper", true, cl);
        @SuppressWarnings({"unchecked", "rawtypes"})
        Object context = Enum.valueOf((Class) Class.forName("mezz.jei.api.ingredients.subtypes.UidContext", true, cl), "Ingredient");
        Object runtime = Neo.stat(internal, "getJeiRuntime");
        if (runtime == null) return "fail\tjei-not-running";
        Object manager = Neo.call(runtime, "getIngredientManager");
        java.lang.reflect.Method helperOf = managerType.getMethod("getIngredientHelper", typeType);
        java.lang.reflect.Method all = managerType.getMethod("getAllIngredients", typeType);
        java.lang.reflect.Method uid = helperType.getMethod("getUniqueId", Object.class, context.getClass());
        List<String> lines = new ArrayList<>();
        for (Object type : (Collection<?>) managerType.getMethod("getRegisteredIngredientTypes").invoke(manager)) {
            Object helper = helperOf.invoke(manager, type);
            for (Object i : (Collection<?>) all.invoke(manager, type)) lines.add(String.valueOf(uid.invoke(helper, i, context)));
        }
        java.util.Collections.sort(lines);
        java.nio.file.Files.write(java.nio.file.Paths.get(path), lines);
        return "ok\t" + lines.size();
    }

    /** NeoForge and Forge: the classes the mod's scan found marked @JeiPlugin. */
    static void fromScan(ClassLoader cl, Object scan) {
        try {
            Set<String> names = new LinkedHashSet<>();
            for (Object a : (Iterable<?>) Neo.call(scan, "getAnnotations")) {
                if ("Lmezz/jei/api/JeiPlugin;".equals(String.valueOf(Neo.call(a, "annotationType")))) {
                    names.add(String.valueOf(Neo.call(a, "memberName")));
                }
            }
            if (names.isEmpty()) return;
            List<Object> made = new ArrayList<>();
            for (String n : names) {
                try {
                    made.add(Neo.make(Neo.cls(cl, n)));
                } catch (Throwable e) {
                    System.out.println("[ResinCraft] live mods: JEI plugin " + n + " not made (" + e + ")");
                }
            }
            join(cl, made);
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: JEI plugins not added (" + e + ")");
        }
    }

    /** Fabric: the mod's "jei_mod_plugin" entrypoints (noted in Fabric Loader's list when the mod was added). */
    static void fromEntrypoints(Object loader, ClassLoader cl, String id) {
        try {
            Class<?> api = Class.forName("mezz.jei.api.IModPlugin", false, cl);
            List<Object> made = new ArrayList<>();
            for (Object c : (Collection<?>) Neo.call(loader, "getEntrypointContainers", "jei_mod_plugin", api)) {
                Object meta = Neo.call(Neo.call(c, "getProvider"), "getMetadata");
                if (!id.equals(Neo.call(meta, "getId"))) continue;
                try {
                    made.add(Neo.call(c, "getEntrypoint"));
                } catch (Throwable e) {
                    System.out.println("[ResinCraft] live mods: JEI plugin of " + id + " not made (" + e + ")");
                }
            }
            if (!made.isEmpty()) join(cl, made);
        } catch (ClassNotFoundException noJei) {
            // No JEI in this game.
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: JEI plugins not added (" + e + ")");
        }
    }

    /** The plugins join the list JEI's starter keeps, before JEI's own internal plugin (which it keeps last). */
    @SuppressWarnings("unchecked")
    private static void join(ClassLoader cl, List<Object> made) throws Exception {
        if (made.isEmpty()) return;
        try {
            Class.forName("mezz.jei.common.Internal", false, cl);
        } catch (ClassNotFoundException noJei) {
            return;
        }
        Object starter = null;
        Object observer = null;
        for (Object root : roots(cl)) {
            if (observer == null) observer = find(root, "StartEventObserver", 2);
            if (starter == null) starter = find(root, "JeiStarter", 4);
        }
        if (starter == null) {
            // JEI's own plugins (JEI itself just added) are in the list it makes; others need it.
            boolean own = true;
            for (Object p : made) own &= p.getClass().getName().startsWith("mezz.jei.");
            if (!own) System.out.println("[ResinCraft] live mods: JEI plugins not added (JEI's starter not found)");
            return;
        }
        Field field = null;
        for (Class<?> c = starter.getClass(); c != null && field == null; c = c.getSuperclass()) {
            try {
                field = c.getDeclaredField("plugins");
            } catch (NoSuchFieldException ignored) {
            }
        }
        if (field == null) throw new NoSuchFieldException("JeiStarter.plugins");
        Neo.reach(field, field.getDeclaringClass());
        List<Object> plugins = (List<Object>) field.get(starter);
        Set<String> have = new LinkedHashSet<>();
        for (Object p : plugins) have.add(p.getClass().getName());
        List<Object> fresh = new ArrayList<>();
        for (Object p : made) if (have.add(p.getClass().getName())) fresh.add(p);
        if (fresh.isEmpty()) return;
        int at = plugins.size();
        if (at > 0 && plugins.get(at - 1).getClass().getName().endsWith(".JeiInternalPlugin")) at--;
        try {
            plugins.addAll(at, fresh);
        } catch (UnsupportedOperationException fixed) {
            List<Object> next = new ArrayList<>(plugins);
            next.addAll(at, fresh);
            field.set(starter, next);
        }
        // What JEI tells each plugin as it's made.
        Object configs = null;
        try {
            configs = Neo.get(starter.getClass(), starter, "configManagerForPlugins");
        } catch (Throwable older) {
            // A JEI without it.
        }
        if (configs != null) {
            for (Object p : fresh) {
                try {
                    Neo.call(p, "onConfigManagerAvailable", configs);
                } catch (Throwable e) {
                    System.out.println("[ResinCraft] live mods: " + p.getClass().getName() + " refused JEI's config manager (" + e + ")");
                }
            }
        }
        pending = observer;
        System.out.println("[ResinCraft] live mods: " + fresh.size() + " JEI plugins added");
    }

    /**
     * Where JEI's starter can be reached from, as JEI's versions differ: newer JEI keeps a restart in its Internal; the
     * listeners JEI hands the game's event bus (Forge, NeoForge) and the client's resource manager (a reload restarts
     * it) hold what starts it. The bus's and the client's collections are looked through for JEI's objects, one field
     * down (the bus's listeners, the resource manager's listeners).
     */
    private static List<Object> roots(ClassLoader cl) {
        List<Object> roots = new ArrayList<>();
        try {
            Class<?> internal = Class.forName("mezz.jei.common.Internal", true, cl);
            Object restart = Neo.get(internal, null, "restartJeiRunnable");
            if (restart != null) roots.add(restart);
        } catch (Throwable older) {
            // A JEI without it.
        }
        for (String holder : new String[] {"net.neoforged.neoforge.common.NeoForge", "net.minecraftforge.common.MinecraftForge"}) {
            try {
                jeiIn(Neo.get(Class.forName(holder, true, cl), null, "EVENT_BUS"), roots);
            } catch (Throwable notThisLoader) {
                // Fabric, or the other one.
            }
        }
        try {
            for (Object part : values(World.client(cl))) {
                if (part != null && !part.getClass().getName().startsWith("java.")) jeiIn(part, roots);
            }
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: JEI's reload listeners not found (" + e + ")");
        }
        return roots;
    }

    /** JEI's objects in the collections and maps (keys and values) `o` keeps in its fields. */
    private static void jeiIn(Object o, List<Object> out) {
        for (Object inner : values(o)) {
            List<Object> items = new ArrayList<>();
            try {
                if (inner instanceof Collection) items.addAll((Collection<?>) inner);
                else if (inner instanceof Map) {
                    items.addAll(((Map<?, ?>) inner).keySet());
                    items.addAll(((Map<?, ?>) inner).values());
                }
            } catch (RuntimeException changing) {
                continue;
            }
            for (Object e : items) if (e != null && e.getClass().getName().startsWith("mezz.jei.")) out.add(e);
        }
    }

    /** The values of an object's own fields (not static, not plain numbers). */
    private static List<Object> values(Object o) {
        List<Object> out = new ArrayList<>();
        if (o == null) return out;
        for (Class<?> c = o.getClass(); c != null && c != Object.class; c = c.getSuperclass()) {
            for (Field f : c.getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers()) || f.getType().isPrimitive()) continue;
                try {
                    out.add(Neo.reach(f, c).get(o));
                } catch (Throwable ignored) {
                }
            }
        }
        return out;
    }

    /** The first object reachable from `root` through its fields (at most `depth` steps) whose class is named `name`. */
    private static Object find(Object root, String name, int depth) {
        if (root == null) return null;
        Map<Object, Boolean> seen = new IdentityHashMap<>();
        Deque<Object[]> todo = new ArrayDeque<>();
        todo.add(new Object[] {root, 0});
        while (!todo.isEmpty()) {
            Object[] next = todo.poll();
            Object o = next[0];
            int d = (Integer) next[1];
            if (o == null || seen.put(o, Boolean.TRUE) != null) continue;
            if (o.getClass().getSimpleName().equals(name)) return o;
            // Only through JEI's own objects (and the method references they hold, named after them).
            if (d >= depth || !o.getClass().getName().startsWith("mezz.jei.")) continue;
            for (Object v : values(o)) todo.add(new Object[] {v, d + 1});
        }
        return null;
    }
}
