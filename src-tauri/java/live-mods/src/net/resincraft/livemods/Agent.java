package net.resincraft.livemods;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.lang.instrument.ClassDefinition;
import java.lang.instrument.Instrumentation;
import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.security.CodeSource;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;

/**
 * ResinCraft's live mods (beta), loaded by the launcher with -javaagent on Fabric (src-tauri/src/game/livemods.rs).
 * It changes mods in a running game without a restart, for the mods that allow it:
 *
 * - add: puts a copy of a new mod's jar on Fabric's class path and runs its main and client entrypoints on the game
 *   thread. A copy, because the class path keeps its jar open and Windows can't rename or delete an open file: the jar
 *   in the mods folder stays free to be turned off, updated or removed. Copies live in the temp folder, one folder per
 *   game (its process id), cleared by a later game once that one has ended.
 * - disable: takes every listener whose class comes from a mod's jar out of Fabric API's events, so the mod stops
 *   reacting to the game; enable puts them back.
 * - guard: a mod added live has its listeners wrapped, so an error in one doesn't crash the game: the mod's listeners
 *   come out of the events instead, and a GUARD_LINE tells the launcher, which turns the file off.
 * - mixins (beta, only sent when the launcher's live mixin mods are on): a mod added with mixin configs has them
 *   registered with Mixin, which is made to pick them up although the game already started; every class the game has
 *   loaded that they target is run through Mixin again (from its bytes before any mixin) and swapped in. That needs a
 *   JetBrains Runtime with -XX:+AllowEnhancedClassRedefinition, since mixins add methods and fields.
 * - update: swaps the code of a loaded mod's classes for its new version's in place (the JVM's class redefinition),
 *   keeping what the mod holds; classes new in that version join the class path. The JVM only swaps method bodies:
 *   a version that adds or removes methods or fields, or changes a class's parents, needs the restart.
 *
 * The launcher only asks for mods with no mixins, access wideners or bundled jars, since those change Minecraft's own
 * code, which this can't undo. Anything else gets the restart card. The launcher talks to it over a socket on
 * 127.0.0.1; every request starts with the token given as the agent's argument. One request per connection, one line
 * each way, fields split by tabs: "token\tadd\tpath\tid\tdepends,…\tmain,…\tclient,…[\tmixin configs,…]", "token\tdisable\tpath",
 * "token\tenable\tpath", "token\tupdate\told path\tnew path\tid". The answer is "ok" or "fail\treason".
 */
public final class Agent {
    /** The launcher reads the port from this line of the game's output. */
    static final String READY_LINE = "[ResinCraft] live mods on port ";
    /** Then, tab-separated: the mod's path in the mods folder, and what went wrong. */
    static final String GUARD_LINE = "[ResinCraft] live mods turned off\t";
    /** Guarding wrappers → the jar of the listener they wrap. */
    private static final Map<Object, String> GUARDED = Collections.synchronizedMap(new IdentityHashMap<>());

    private static String token = "";
    /** Listeners taken out per jar (its normalized path): {event, phase, listener}. */
    private static final Map<String, List<Object[]>> OFF = new HashMap<>();
    /** Mods added live: id → jar. */
    private static final Map<String, String> ADDED = new HashMap<>();
    /**
     * Mods changed live (normalized path in the mods folder) → the jars their classes come from (normalized): the copy
     * put on the class path, and after an update the old version's jars too (swapped classes keep where they came from).
     */
    private static final Map<String, Set<String>> JARS = new HashMap<>();
    private static Instrumentation instrumentation;
    /** Copies made so far: each gets its own name. */
    private static int COUNT;

    private Agent() {}

    public static void premain(String args, Instrumentation inst) {
        token = args == null ? "" : args.trim();
        instrumentation = inst;
        Thread t = new Thread(Agent::serve, "ResinCraft live mods");
        t.setDaemon(true);
        t.start();
    }

    private static void serve() {
        try (ServerSocket server = new ServerSocket(0, 4, InetAddress.getLoopbackAddress())) {
            System.out.println(READY_LINE + server.getLocalPort());
            System.out.flush();
            sweep();
            while (true) {
                try (Socket s = server.accept()) {
                    s.setSoTimeout(30_000);
                    BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                    Writer out = new OutputStreamWriter(s.getOutputStream(), StandardCharsets.UTF_8);
                    String answer;
                    try {
                        answer = handle(in.readLine());
                    } catch (Throwable e) {
                        answer = "fail\t" + oneLine(e);
                    }
                    out.write(answer + "\n");
                    out.flush();
                } catch (Throwable ignored) {
                    // A broken connection: wait for the next.
                }
            }
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods unavailable: " + oneLine(e));
        }
    }

    static String handle(String line) throws Exception {
        if (line == null) return "fail\tempty";
        String[] f = line.split("\t", -1);
        if (f.length < 3 || !f[0].equals(token)) return "fail\ttoken";
        Object loader = loaderImpl();
        Object game = call(loader, "getGameInstance");
        if (game == null) return "fail\tnot-ready";
        ClassLoader knot = knot();
        String op = f[1];
        String key = norm(f[2]);
        // A jar changed live is known by its copies' paths.
        Set<String> jar = jarsOf(key);
        switch (op) {
            case "add":
                if (f.length < 7) return "fail\tbad-request";
                List<String> mixins = f.length > 7 ? list(f[7]) : new ArrayList<>();
                return onGame(game, () -> add(loader, knot, f[2], key, f[3], list(f[4]), list(f[5]), list(f[6]), mixins));
            case "disable":
                return onGame(game, () -> {
                    synchronized (OFF) {
                        if (!OFF.containsKey(key)) OFF.put(key, take(knot, jar));
                    }
                    return "ok";
                });
            case "update":
                if (f.length < 5) return "fail\tbad-request";
                return onGame(game, () -> update(knot, key, f[3], f[4]));
            case "enable":
                return onGame(game, () -> {
                    List<Object[]> back;
                    synchronized (OFF) {
                        back = OFF.remove(key);
                    }
                    if (back == null) return "fail\tunknown";
                    restore(knot, back);
                    return "ok";
                });
            default:
                return "fail\tbad-request";
        }
    }

    private static String add(Object loader, ClassLoader knot, String path, String key, String id, List<String> depends, List<String> main, List<String> client, List<String> mixins) {
        // Mixins need the JetBrains Runtime's redefinition: without it, nothing is touched.
        if (!mixins.isEmpty() && !enhanced()) return "fail\tneeds-jbr";
        try {
            synchronized (ADDED) {
                if (ADDED.containsKey(id) || loaded(loader, id)) return "fail\tloaded";
                for (String d : depends) {
                    if (!ADDED.containsKey(d) && !loaded(loader, d)) return "fail\tneeds\t" + d;
                }
                ADDED.put(id, key);
            }
            Path copy = copyOf(Paths.get(path));
            synchronized (JARS) {
                JARS.put(key, new LinkedHashSet<>(Collections.singleton(norm(copy.toString()))));
            }
            addToClassPath(copy);
            if (!mixins.isEmpty()) {
                String failed = applyMixins(knot, id, mixins);
                // Registered configs can't be taken back: the restart sorts it out.
                if (failed != null) return failed;
            }
            for (String c : main) start(knot, c, "onInitialize");
            for (String c : client) start(knot, c, "onInitializeClient");
            guard(knot, key);
            return "ok";
        } catch (Throwable e) {
            // Whatever it hooked up before failing comes out again; its classes stay loaded until the restart.
            try {
                take(knot, jarsOf(key));
            } catch (Throwable ignored) {
            }
            return "fail\tstart\t" + oneLine(e);
        }
    }

    /** Whether this JVM redefines classes with new methods and fields (a JetBrains Runtime started with the flag). */
    static boolean enhanced() {
        try {
            Object runtime = Class.forName("java.lang.management.ManagementFactory").getMethod("getRuntimeMXBean").invoke(null);
            Object args = Class.forName("java.lang.management.RuntimeMXBean").getMethod("getInputArguments").invoke(runtime);
            return ((List<?>) args).contains("-XX:+AllowEnhancedClassRedefinition");
        } catch (Throwable e) {
            return false;
        }
    }

    /**
     * Live mixin mods (beta): registers the mod's mixin configs, makes Mixin select them although the game started long
     * ago, and runs every loaded class they target through Mixin again, from that class's bytes before any mixin, so
     * the new mixins join the ones already there. The classes are swapped in all at once. Null when done, else the
     * failure to answer.
     */
    private static String applyMixins(ClassLoader knot, String id, List<String> configs) {
        try {
            Class<?> mixins = Class.forName("org.spongepowered.asm.mixin.Mixins", true, knot);
            Class<?> iConfig = Class.forName("org.spongepowered.asm.mixin.extensibility.IMixinConfig", true, knot);
            Class<?> envClass = Class.forName("org.spongepowered.asm.mixin.MixinEnvironment", true, knot);
            for (String c : configs) mixins.getMethod("addConfiguration", String.class).invoke(null, c);
            // What Fabric gives each mod's configs at start: the mod's id, and which Mixin behavior it expects.
            String keyId = "fabric-modId", keyCompat = "fabric-compat";
            Object compat = null;
            try {
                Class<?> fabric = Class.forName("org.spongepowered.asm.mixin.FabricUtil", true, knot);
                keyId = (String) fabric.getField("KEY_MOD_ID").get(null);
                keyCompat = (String) fabric.getField("KEY_COMPATIBILITY").get(null);
                compat = fabric.getField("COMPATIBILITY_LATEST").get(null);
            } catch (Throwable ignored) {
            }
            List<Object> mine = new ArrayList<>();
            for (Object cfg : (Collection<?>) mixins.getMethod("getConfigs").invoke(null)) {
                Method getName = cfg.getClass().getMethod("getName");
                getName.setAccessible(true);
                if (!configs.contains((String) getName.invoke(cfg))) continue;
                Method getConfig = cfg.getClass().getMethod("getConfig");
                getConfig.setAccessible(true);
                Object config = getConfig.invoke(cfg);
                Method decorate = iConfig.getMethod("decorate", String.class, Object.class);
                decorate.invoke(config, keyId, id);
                if (compat != null) decorate.invoke(config, keyCompat, compat);
                // Mixin refuses a required config whose targets are loaded already ("loaded too early"); one that isn't
                // required only logs that, and keeps the target, which the swap below then changes. Any later failure of
                // this mod's mixins is logged too, instead of stopping the game.
                setField(config, "requiredValue", Boolean.FALSE);
                setField(config, "required", false);
                mine.add(config);
            }
            if (mine.size() < configs.size()) return "fail\tmixin\tconfig not found";

            // Mixin only selects new configs before it transformed anything; its own select does it now.
            Object env = envClass.getMethod("getCurrentEnvironment").invoke(null);
            Object transformer = envClass.getMethod("getActiveTransformer").invoke(env);
            Object processor = field(transformer, "processor");
            Method select = processor.getClass().getDeclaredMethod("select", envClass);
            select.setAccessible(true);
            synchronized (processor) {
                select.invoke(processor, field(processor, "currentEnvironment"));
            }

            Set<String> targets = new LinkedHashSet<>();
            for (Object config : mine) {
                for (Object t : (Set<?>) iConfig.getMethod("getTargets").invoke(config)) targets.add(((String) t).replace('/', '.'));
            }
            Object delegate = field(knot, "delegate");
            Method before = delegate.getClass().getMethod("getPreMixinClassBytes", String.class);
            before.setAccessible(true);
            Method transform = Class.forName("org.spongepowered.asm.mixin.transformer.IMixinTransformer", true, knot)
                    .getMethod("transformClassBytes", String.class, String.class, byte[].class);
            List<ClassDefinition> defs = new ArrayList<>();
            for (Class<?> c : instrumentation.getAllLoadedClasses()) {
                if (c.getClassLoader() != knot || !targets.contains(c.getName())) continue;
                byte[] raw = (byte[]) before.invoke(delegate, c.getName());
                if (raw == null) continue;
                defs.add(new ClassDefinition(c, (byte[]) transform.invoke(transformer, c.getName(), c.getName(), raw)));
            }
            if (!defs.isEmpty()) instrumentation.redefineClasses(defs.toArray(new ClassDefinition[0]));
            System.out.println("[ResinCraft] live mods: mixins of " + id + " applied (" + defs.size() + " loaded classes changed, "
                    + targets.size() + " targets)");
            return null;
        } catch (Throwable e) {
            return "fail\tmixin\t" + oneLine(e);
        }
    }

    private static void setField(Object o, String name, Object value) throws Exception {
        for (Class<?> c = o.getClass(); c != null; c = c.getSuperclass()) {
            try {
                Field f = c.getDeclaredField(name);
                f.setAccessible(true);
                f.set(o, value);
                return;
            } catch (NoSuchFieldException ignored) {
            }
        }
        throw new NoSuchFieldException(name);
    }

    /** A field of `o` by name, from its class or a parent's, whatever its access. */
    private static Object field(Object o, String name) throws Exception {
        for (Class<?> c = o.getClass(); c != null; c = c.getSuperclass()) {
            try {
                Field f = c.getDeclaredField(name);
                f.setAccessible(true);
                return f.get(o);
            } catch (NoSuchFieldException ignored) {
            }
        }
        throw new NoSuchFieldException(name);
    }

    /**
     * Swaps the classes the mod at `oldKey` has loaded for those in `newPath` (its new version, mod id `id`). Classes the
     * old version has but hasn't loaded yet are loaded first, so they can't come from the old jar later.
     */
    private static String update(ClassLoader knot, String oldKey, String newPath, String id) throws Exception {
        Set<String> oldJars = jarsOf(oldKey);
        Map<String, byte[]> fresh = classesIn(Paths.get(newPath));
        Map<String, Class<?>> loaded = new HashMap<>();
        for (Class<?> c : instrumentation.getAllLoadedClasses()) {
            if (c.getClassLoader() == knot && fresh.containsKey(c.getName())) loaded.put(c.getName(), c);
        }
        for (String name : fresh.keySet()) {
            if (loaded.containsKey(name)) continue;
            URL at = knot.getResource(name.replace('.', '/') + ".class");
            if (at != null && oldJars.contains(norm(pathOf(at)))) loaded.put(name, Class.forName(name, false, knot));
        }
        List<ClassDefinition> defs = new ArrayList<>();
        for (Map.Entry<String, Class<?>> e : loaded.entrySet()) {
            String from = jarOfClass(e.getValue());
            // A class of the same name from another mod: not this one's to change.
            if (from == null || !oldJars.contains(from)) return "fail\tclash\t" + e.getKey();
            defs.add(new ClassDefinition(e.getValue(), fresh.get(e.getKey())));
        }
        try {
            if (!defs.isEmpty()) instrumentation.redefineClasses(defs.toArray(new ClassDefinition[0]));
        } catch (Throwable e) {
            return "fail\tshape\t" + oneLine(e);
        }
        // Classes new in this version load from its copy.
        Path copy = copyOf(Paths.get(newPath));
        addToClassPath(copy);
        String newKey = norm(newPath);
        synchronized (JARS) {
            Set<String> all = new LinkedHashSet<>(oldJars);
            all.add(norm(copy.toString()));
            JARS.remove(oldKey);
            JARS.put(newKey, all);
        }
        synchronized (ADDED) {
            ADDED.put(id, newKey);
        }
        synchronized (OFF) {
            List<Object[]> off = OFF.remove(oldKey);
            if (off != null) OFF.put(newKey, off);
        }
        System.out.println("[ResinCraft] live mods: updated " + id + " (" + defs.size() + " classes swapped)");
        return "ok";
    }

    /** Every class in a jar: binary name → bytes (Java 9+ versioned copies and module-info left out). */
    private static Map<String, byte[]> classesIn(Path jar) throws Exception {
        Map<String, byte[]> out = new LinkedHashMap<>();
        try (ZipFile zip = new ZipFile(jar.toFile())) {
            Enumeration<? extends ZipEntry> all = zip.entries();
            while (all.hasMoreElements()) {
                ZipEntry e = all.nextElement();
                String n = e.getName();
                if (e.isDirectory() || !n.endsWith(".class") || n.startsWith("META-INF/") || n.endsWith("module-info.class")) continue;
                try (java.io.InputStream in = zip.getInputStream(e)) {
                    out.put(n.substring(0, n.length() - 6).replace('/', '.'), in.readAllBytes());
                }
            }
        }
        return out;
    }

    private static void addToClassPath(Path jar) throws Exception {
        Object launcher = Class.forName("net.fabricmc.loader.impl.launch.FabricLauncherBase").getMethod("getLauncher").invoke(null);
        launcher.getClass().getMethod("addToClassPath", Path.class, String[].class).invoke(launcher, jar, new String[0]);
    }

    private static Set<String> jarsOf(String key) {
        synchronized (JARS) {
            Set<String> s = JARS.get(key);
            return s == null ? Collections.singleton(key) : new LinkedHashSet<>(s);
        }
    }

    /** The live copies' folder: one per game, named after its process id. */
    private static Path copies() {
        return Paths.get(System.getProperty("java.io.tmpdir"), "resincraft-live-mods");
    }

    /** Copies `jar` into this game's folder, under a name no other copy has. */
    private static Path copyOf(Path jar) throws Exception {
        Path dir = copies().resolve(Long.toString(ProcessHandle.current().pid()));
        Files.createDirectories(dir);
        Path to;
        synchronized (JARS) {
            to = dir.resolve(COUNT++ + "-" + jar.getFileName());
        }
        return Files.copy(jar, to, StandardCopyOption.REPLACE_EXISTING);
    }

    /** Deletes the copies of games that have ended. */
    private static void sweep() {
        try (DirectoryStream<Path> games = Files.newDirectoryStream(copies())) {
            for (Path game : games) {
                long pid;
                try {
                    pid = Long.parseLong(game.getFileName().toString());
                } catch (NumberFormatException e) {
                    continue;
                }
                if (pid == ProcessHandle.current().pid() || ProcessHandle.of(pid).isPresent()) continue;
                try (DirectoryStream<Path> files = Files.newDirectoryStream(game)) {
                    for (Path f : files) Files.deleteIfExists(f);
                }
                Files.deleteIfExists(game);
            }
        } catch (Throwable ignored) {
            // No folder yet, or a file still in use: a later game tries again.
        }
    }

    private static void start(ClassLoader knot, String name, String method) throws Exception {
        Class<?> c = Class.forName(name, true, knot);
        Object o = c.getDeclaredConstructor().newInstance();
        Method m = c.getMethod(method);
        m.invoke(o);
    }

    /** Takes every listener from `jar` out of every Fabric API event; returns what it took. */
    static List<Object[]> take(ClassLoader knot, String jar) throws Exception {
        return take(knot, Collections.singleton(jar));
    }

    /** Takes every listener whose class comes from one of `jars` out of every Fabric API event. */
    static List<Object[]> take(ClassLoader knot, Set<String> jars) throws Exception {
        Events e = new Events(knot);
        List<Object[]> taken = new ArrayList<>();
        for (Object event : e.all()) {
            synchronized (e.lock.get(event)) {
                boolean changed = false;
                int total = 0;
                for (Object phase : ((Map<?, ?>) e.phases.get(event)).values()) {
                    Object[] ls = (Object[]) e.listeners.get(phase);
                    List<Object> keep = new ArrayList<>(ls.length);
                    for (Object l : ls) {
                        if (jars.contains(jarOf(l))) taken.add(new Object[] {event, phase, l});
                        else keep.add(l);
                    }
                    if (keep.size() != ls.length) {
                        e.listeners.set(phase, keep.toArray((Object[]) Array.newInstance(ls.getClass().getComponentType(), 0)));
                        changed = true;
                    }
                    total += keep.size();
                }
                if (changed) e.rebuild.invoke(event, total);
            }
        }
        return taken;
    }

    /** Puts listeners `take` took back into their events. */
    static void restore(ClassLoader knot, List<Object[]> taken) throws Exception {
        Events e = new Events(knot);
        Map<Object, List<Object[]>> byEvent = new IdentityHashMap<>();
        for (Object[] t : taken) byEvent.computeIfAbsent(t[0], k -> new ArrayList<>()).add(t);
        for (Map.Entry<Object, List<Object[]>> en : byEvent.entrySet()) {
            Object event = en.getKey();
            synchronized (e.lock.get(event)) {
                for (Object[] t : en.getValue()) {
                    Object[] ls = (Object[]) e.listeners.get(t[1]);
                    Object[] more = (Object[]) Array.newInstance(ls.getClass().getComponentType(), ls.length + 1);
                    System.arraycopy(ls, 0, more, 0, ls.length);
                    more[ls.length] = t[2];
                    e.listeners.set(t[1], more);
                }
                int total = 0;
                for (Object phase : ((Map<?, ?>) e.phases.get(event)).values()) total += ((Object[]) e.listeners.get(phase)).length;
                e.rebuild.invoke(event, total);
            }
        }
    }

    /** Fabric API's event internals (fabric-api-base), looked up in the game's class loader. */
    private static final class Events {
        final Collection<?> set;
        final Field lock;
        final Field phases;
        final Field listeners;
        final Method rebuild;

        Events(ClassLoader knot) throws Exception {
            Class<?> factory = Class.forName("net.fabricmc.fabric.impl.base.event.EventFactoryImpl", true, knot);
            Class<?> event = Class.forName("net.fabricmc.fabric.impl.base.event.ArrayBackedEvent", true, knot);
            Class<?> phase = Class.forName("net.fabricmc.fabric.impl.base.event.EventPhaseData", true, knot);
            set = (Collection<?>) open(factory.getDeclaredField("ARRAY_BACKED_EVENTS")).get(null);
            lock = open(event.getDeclaredField("lock"));
            phases = open(event.getDeclaredField("phases"));
            listeners = open(phase.getDeclaredField("listeners"));
            rebuild = event.getDeclaredMethod("rebuildInvoker", int.class);
            rebuild.setAccessible(true);
        }

        List<Object> all() {
            // Events can be made on other threads meanwhile: copy, and try again if that raced.
            for (int i = 0; ; i++) {
                try {
                    synchronized (set) {
                        return new ArrayList<>(set);
                    }
                } catch (RuntimeException e) {
                    if (i >= 3) throw e;
                }
            }
        }
    }

    private static Field open(Field f) {
        f.setAccessible(true);
        return f;
    }

    /**
     * Wraps the listeners of the mod at `key` (added live) so that an error in one turns the mod off instead of
     * crashing the game. A listener returning a value gets a neutral one back when it failed: PASS or DEFAULT for an
     * enum that has it (Fabric's ActionResult, TriState), else zero, false or null.
     */
    static void guard(ClassLoader knot, String key) throws Exception {
        Set<String> jars = jarsOf(key);
        Events e = new Events(knot);
        for (Object event : e.all()) {
            synchronized (e.lock.get(event)) {
                boolean changed = false;
                int total = 0;
                for (Object phase : ((Map<?, ?>) e.phases.get(event)).values()) {
                    Object[] ls = (Object[]) e.listeners.get(phase);
                    Class<?> type = ls.getClass().getComponentType();
                    total += ls.length;
                    if (!type.isInterface()) continue;
                    Object[] next = ls.clone();
                    for (int i = 0; i < ls.length; i++) {
                        String jar = jarOf(ls[i]);
                        if (jar == null || !jars.contains(jar) || GUARDED.containsKey(ls[i])) continue;
                        next[i] = wrap(knot, type, ls[i], jar, key);
                        changed = true;
                    }
                    if (changed) e.listeners.set(phase, next);
                }
                if (changed) e.rebuild.invoke(event, total);
            }
        }
    }

    private static Object wrap(ClassLoader knot, Class<?> type, Object listener, String jar, String key) {
        InvocationHandler h = (proxy, method, args) -> {
            if (method.getDeclaringClass() == Object.class) {
                switch (method.getName()) {
                    case "equals": return proxy == args[0];
                    case "hashCode": return System.identityHashCode(proxy);
                    case "toString": return "ResinCraft guard for " + listener;
                    default: return method.invoke(listener, args);
                }
            }
            try {
                return method.invoke(listener, args);
            } catch (InvocationTargetException failed) {
                fail(knot, key, failed.getCause());
                return neutral(method.getReturnType());
            }
        };
        Object proxy = Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] {type}, h);
        GUARDED.put(proxy, jar);
        return proxy;
    }

    /** A live mod's listener threw: its listeners come out (on this thread, which is the one that called them). */
    static void fail(ClassLoader knot, String key, Throwable why) {
        synchronized (OFF) {
            if (OFF.containsKey(key)) return;
            try {
                OFF.put(key, take(knot, jarsOf(key)));
            } catch (Throwable e) {
                OFF.put(key, new ArrayList<>());
            }
        }
        System.out.println(GUARD_LINE + key + "\t" + oneLine(why));
        System.out.flush();
    }

    static Object neutral(Class<?> type) {
        if (type == void.class) return null;
        if (type == boolean.class) return false;
        if (type == char.class) return '\0';
        if (type == byte.class) return (byte) 0;
        if (type == short.class) return (short) 0;
        if (type == int.class) return 0;
        if (type == long.class) return 0L;
        if (type == float.class) return 0f;
        if (type == double.class) return 0d;
        if (type.isEnum()) {
            for (Object c : type.getEnumConstants()) {
                String n = ((Enum<?>) c).name();
                if (n.equals("PASS") || n.equals("DEFAULT")) return c;
            }
        }
        return null;
    }

    /** The jar a listener's class was loaded from (lambdas share their host class's), normalized; null if none. */
    static String jarOf(Object listener) {
        String guarded = GUARDED.get(listener);
        if (guarded != null) return guarded;
        return jarOfClass(listener.getClass());
    }

    /** The jar a class was loaded from, normalized; null if none. */
    static String jarOfClass(Class<?> c) {
        try {
            CodeSource cs = c.getProtectionDomain().getCodeSource();
            if (cs == null || cs.getLocation() == null) return null;
            return norm(pathOf(cs.getLocation()));
        } catch (Throwable e) {
            return null;
        }
    }

    private static String pathOf(URL url) throws Exception {
        String s = url.toString();
        if (s.startsWith("jar:")) {
            s = s.substring(4);
            int bang = s.indexOf("!/");
            if (bang >= 0) s = s.substring(0, bang);
        }
        return Paths.get(new URI(s)).toString();
    }

    static String norm(String path) {
        String p = Paths.get(path).toAbsolutePath().normalize().toString();
        return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win") ? p.toLowerCase(Locale.ROOT) : p;
    }

    private static Object loaderImpl() throws Exception {
        return Class.forName("net.fabricmc.loader.impl.FabricLoaderImpl").getField("INSTANCE").get(null);
    }

    private static ClassLoader knot() throws Exception {
        Object launcher = Class.forName("net.fabricmc.loader.impl.launch.FabricLauncherBase").getMethod("getLauncher").invoke(null);
        return (ClassLoader) launcher.getClass().getMethod("getTargetClassLoader").invoke(launcher);
    }

    private static boolean loaded(Object loader, String id) throws Exception {
        return (Boolean) loader.getClass().getMethod("isModLoaded", String.class).invoke(loader, id);
    }

    private static Object call(Object o, String method) throws Exception {
        return o.getClass().getMethod(method).invoke(o);
    }

    /** Runs `task` on the game's thread (Minecraft is an Executor for it) and waits for its answer. */
    interface Task {
        String run() throws Exception;
    }

    private static String onGame(Object game, Task task) throws Exception {
        if (!(game instanceof Executor)) return task.run();
        CompletableFuture<String> done = new CompletableFuture<>();
        ((Executor) game).execute(() -> {
            try {
                done.complete(task.run());
            } catch (Throwable e) {
                done.complete("fail\t" + oneLine(e));
            }
        });
        return done.get(20, TimeUnit.SECONDS);
    }

    private static List<String> list(String csv) {
        List<String> out = new ArrayList<>();
        for (String s : csv.split(",")) if (!s.trim().isEmpty()) out.add(s.trim());
        return out;
    }

    private static String oneLine(Throwable e) {
        Throwable t = e instanceof InvocationTargetException && e.getCause() != null ? e.getCause() : e;
        String m = t.getClass().getSimpleName() + (t.getMessage() == null ? "" : ": " + t.getMessage());
        return m.replace('\t', ' ').replace('\n', ' ').replace('\r', ' ');
    }
}
