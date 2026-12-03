package net.resincraft.livemods;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.lang.instrument.Instrumentation;
import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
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
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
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
 *
 * The launcher only asks for mods with no mixins, access wideners or bundled jars, since those change Minecraft's own
 * code, which this can't undo. Anything else gets the restart card. The launcher talks to it over a socket on
 * 127.0.0.1; every request starts with the token given as the agent's argument. One request per connection, one line
 * each way, fields split by tabs: "token\tadd\tpath\tid\tdepends,…\tmain,…\tclient,…", "token\tdisable\tpath",
 * "token\tenable\tpath". The answer is "ok" or "fail\treason".
 */
public final class Agent {
    /** The launcher reads the port from this line of the game's output. */
    static final String READY_LINE = "[ResinCraft] live mods on port ";

    private static String token = "";
    /** Listeners taken out per jar (its normalized path): {event, phase, listener}. */
    private static final Map<String, List<Object[]>> OFF = new HashMap<>();
    /** Mods added live: id → jar. */
    private static final Map<String, String> ADDED = new HashMap<>();
    /** Jars added live (normalized path in the mods folder) → the copy on the class path (normalized). */
    private static final Map<String, String> COPIES = new HashMap<>();

    private Agent() {}

    public static void premain(String args, Instrumentation inst) {
        token = args == null ? "" : args.trim();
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
        // A jar added live is known by its copy's path.
        String jar = copyKey(key);
        switch (op) {
            case "add":
                if (f.length < 7) return "fail\tbad-request";
                return onGame(game, () -> add(loader, knot, f[2], key, f[3], list(f[4]), list(f[5]), list(f[6])));
            case "disable":
                return onGame(game, () -> {
                    synchronized (OFF) {
                        if (!OFF.containsKey(key)) OFF.put(key, take(knot, jar));
                    }
                    return "ok";
                });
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

    private static String add(Object loader, ClassLoader knot, String path, String key, String id, List<String> depends, List<String> main, List<String> client) {
        try {
            synchronized (ADDED) {
                if (ADDED.containsKey(id) || loaded(loader, id)) return "fail\tloaded";
                for (String d : depends) {
                    if (!ADDED.containsKey(d) && !loaded(loader, d)) return "fail\tneeds\t" + d;
                }
                ADDED.put(id, key);
            }
            Path copy = copyOf(Paths.get(path));
            synchronized (COPIES) {
                COPIES.put(key, norm(copy.toString()));
            }
            Object launcher = Class.forName("net.fabricmc.loader.impl.launch.FabricLauncherBase").getMethod("getLauncher").invoke(null);
            launcher.getClass().getMethod("addToClassPath", Path.class, String[].class).invoke(launcher, copy, new String[0]);
            for (String c : main) start(knot, c, "onInitialize");
            for (String c : client) start(knot, c, "onInitializeClient");
            return "ok";
        } catch (Throwable e) {
            // Whatever it hooked up before failing comes out again; its classes stay loaded until the restart.
            try {
                take(knot, copyKey(key));
            } catch (Throwable ignored) {
            }
            return "fail\tstart\t" + oneLine(e);
        }
    }

    private static String copyKey(String key) {
        synchronized (COPIES) {
            return COPIES.getOrDefault(key, key);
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
        synchronized (COPIES) {
            to = dir.resolve(COPIES.size() + "-" + jar.getFileName());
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
                        if (jar.equals(jarOf(l))) taken.add(new Object[] {event, phase, l});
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

    /** The jar a listener's class was loaded from (lambdas share their host class's), normalized; null if none. */
    static String jarOf(Object listener) {
        try {
            CodeSource cs = listener.getClass().getProtectionDomain().getCodeSource();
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
