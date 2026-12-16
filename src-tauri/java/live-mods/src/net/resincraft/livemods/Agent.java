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
import java.lang.reflect.Modifier;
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
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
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
 *   Its access widener joins Fabric's (the loaded classes it names are swapped in widened the same way) and its
 *   preLaunch entrypoints run first. A mod whose mixins set things up as objects of an already loaded class are made
 *   (a field with a starting value, code added to a constructor or a static initializer) gets the restart instead:
 *   objects the game made at its start never get that, and the mod fails on them later (Sodium does).
 * - add also puts the mod in Fabric Loader's mod list, as it does with the mods it finds at the start: mods that look
 *   themselves up (getModContainer) find themselves, and Fabric API makes the mod's resource pack from that list. When
 *   the mod has assets, the resources are reloaded (as F3+T does), so its textures, models and lang files load.
 * - update: swaps the code of a loaded mod's classes for its new version's in place (the JVM's class redefinition),
 *   keeping what the mod holds; classes new in that version join the class path. The JVM only swaps method bodies:
 *   a version that adds or removes methods or fields, or changes a class's parents, needs the restart.
 *
 * The launcher only asks for mods with no mixins, access wideners or bundled jars, since those change Minecraft's own
 * code, which this can't undo. Anything else gets the restart card. The launcher talks to it over a socket on
 * 127.0.0.1; every request starts with the token given as the agent's argument. One request per connection, one line
 * each way, fields split by tabs: "token\tadd\tpath\tid\tdepends,…\tmain,…\tclient,…[\tmixin configs,…\taccess widener\tpreLaunch,…]", "token\tdisable\tpath",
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

    static Instrumentation instrumentation() {
        return instrumentation;
    }

    public static void premain(String args, Instrumentation inst) {
        token = args == null ? "" : args.trim();
        instrumentation = inst;
        Thread t = new Thread(Agent::serve, "ResinCraft live mods");
        t.setDaemon(true);
        t.start();
    }

    private static void serve() {
        try (ServerSocket server = new ServerSocket(0, 4, InetAddress.getByAddress(new byte[] {127, 0, 0, 1}))) {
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
        ClassLoader neo = Neo.game();
        // A command in the open world, for the launcher's checks (World.command).
        if (f[1].equals("command")) return World.command(neo != null ? neo : knot(), f[2]);
        // A TikTok action's command (stream/tiktok in the launcher, which checked it against the streamer's allow-list).
        if (f[1].equals("stream")) return World.stream(neo != null ? neo : knot(), f[2]);
        World.asked();
        // Several mods and packs at once: their reloads wait for the flush, which does each once (World.hold).
        if (f[1].equals("hold") || f[1].equals("flush") || f[1].equals("packs")) {
            ClassLoader game = neo != null ? neo : knot();
            if (f[1].equals("hold")) {
                World.hold(game);
                return "ok";
            }
            Object client = World.client(game);
            if (client == null) return "fail	not-ready";
            if (f[1].equals("flush")) return onGame(client, () -> World.flush(game));
            return onGame(client, () -> World.packs(game, f[2]));
        }
        // A mod's registrations wait for a world data reload in progress (the server reads the registries meanwhile).
        if (f[1].equals("add")) {
            World.awaitReload();
            // The world's server waits while the mod goes in (World.holdServer).
            Runnable release = World.holdServer(neo != null ? neo : knot());
            try {
                return neo != null ? Neo.handle(neo, f) : handleFabric(f);
            } finally {
                release.run();
            }
        }
        return neo != null ? Neo.handle(neo, f) : handleFabric(f);
    }

    private static String handleFabric(String[] f) throws Exception {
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
                String widener = f.length > 8 ? f[8].trim() : "";
                List<String> preLaunch = f.length > 9 ? list(f[9]) : new ArrayList<>();
                return onGame(game, () -> add(loader, knot, f[2], key, f[3], list(f[4]), list(f[5]), list(f[6]), mixins, widener, preLaunch));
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

    private static String add(Object loader, ClassLoader knot, String path, String key, String id, List<String> depends, List<String> main, List<String> client, List<String> mixins, String widener, List<String> preLaunch) {
        // Changing Minecraft's own classes needs the JetBrains Runtime's redefinition: without it, nothing is touched.
        boolean changes = !mixins.isEmpty() || !widener.isEmpty();
        if (changes && !enhanced()) return "fail\tneeds-jbr";
        try {
            List<String> replays;
            synchronized (REPLAYS) {
                REPLAYS.clear();
                if (!mixins.isEmpty()) {
                    String bound = startupBound(knot, Paths.get(path), mixins);
                    if (bound != null) return "fail\tneeds-start\t" + bound;
                }
                replays = new ArrayList<>(REPLAYS);
            }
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
            register(loader, copy);
            Set<String> changed = new LinkedHashSet<>();
            if (changes) {
                Set<String> widened = widener.isEmpty() ? new LinkedHashSet<>() : widen(knot, copy, widener);
                for (String c : preLaunch) start(knot, c, "onPreLaunch");
                String failed = applyMixins(knot, id, mixins, widened, changed);
                // Registered configs can't be taken back: the restart sorts it out.
                if (failed != null) return failed;
            }
            lateKeys(knot);
            List<Object[]> opened = openRegistries(knot);
            try {
                for (String c : main) start(knot, c, "onInitialize");
                for (String c : client) start(knot, c, "onInitializeClient");
                // The mod's hooks into the game's start run after its entrypoints, as at a start (the client's
                // entrypoints run early in its constructor): what they announce (JEI's own startup event) is listened for.
                replay(knot, replays);
            } finally {
                closeRegistries(opened);
            }
            showKeys(knot);
            guard(knot, key);
            lateEvents(knot, key);
            Jei.fromEntrypoints(loader, knot, id);
            if (hasAssets(copy)) World.reloadResources(knot, null);
            World.afterAdd(knot, copy);
            return "ok";
        } catch (Throwable e) {
            // The whole trace goes to the game's log, for finding out why.
            System.err.println("[ResinCraft] live mods: " + id + " failed to start");
            e.printStackTrace();
            // Whatever it hooked up before failing comes out again; its classes stay loaded until the restart.
            try {
                take(knot, jarsOf(key));
            } catch (Throwable ignored) {
            }
            return "fail\tstart\t" + oneLine(e);
        }
    }

    /**
     * Puts the mod in the jar at `jar` (its copy, on the class path) in Fabric Loader's mod list, the way Fabric adds the
     * mods it found at the start: its fabric.mod.json read by Fabric's own parser, a container made from that, listed
     * under its id and the ids it provides. Runs on the game thread, where the list is read.
     */
    private static void register(Object loader, Path jar) throws Exception {
        ClassLoader fabric = loader.getClass().getClassLoader();
        Class<?> parser = Class.forName("net.fabricmc.loader.impl.metadata.ModMetadataParser", true, fabric);
        Class<?> versions = Class.forName("net.fabricmc.loader.impl.metadata.VersionOverrides", true, fabric);
        Class<?> depends = Class.forName("net.fabricmc.loader.impl.metadata.DependencyOverrides", true, fabric);
        Class<?> candidate = Class.forName("net.fabricmc.loader.impl.discovery.ModCandidateImpl", true, fabric);
        Class<?> container = Class.forName("net.fabricmc.loader.impl.ModContainerImpl", true, fabric);
        Object meta;
        try (ZipFile z = new ZipFile(jar.toFile())) {
            ZipEntry e = z.getEntry("fabric.mod.json");
            if (e == null) throw new IllegalStateException("no fabric.mod.json");
            Path config = (Path) call(loader, "getConfigDir");
            boolean dev = (Boolean) call(loader, "isDevelopmentEnvironment");
            Method parse = parser.getMethod("parseMetadata", java.io.InputStream.class, String.class, List.class, versions, depends, boolean.class);
            meta = parse.invoke(null, z.getInputStream(e), jar.toString(), new ArrayList<String>(),
                    versions.getConstructor().newInstance(), depends.getConstructor(Path.class).newInstance(config), dev);
        }
        Method plain = null;
        for (Method m : candidate.getDeclaredMethods()) if (m.getName().equals("createPlain") && m.getParameterCount() == 4) plain = m;
        if (plain == null) throw new NoSuchMethodException("ModCandidateImpl.createPlain");
        plain.setAccessible(true);
        Object cand = plain.invoke(null, new ArrayList<>(Collections.singletonList(jar)), meta, false, new ArrayList<>());
        Object mod = container.getConstructor(candidate).newInstance(cand);
        @SuppressWarnings("unchecked")
        List<Object> mods = (List<Object>) field(loader, "mods");
        @SuppressWarnings("unchecked")
        Map<String, Object> byId = (Map<String, Object>) field(loader, "modMap");
        mods.add(mod);
        byId.put((String) call(cand, "getId"), mod);
        for (Object provided : (Collection<?>) call(cand, "getProvides")) byId.put((String) provided, mod);
        // Its entrypoints, as Fabric Loader's setup notes them: other mods ask for them by key ("modmenu",
        // "jei_mod_plugin"), and a mod asks for its own (JEI finds its plugins that way).
        try {
            Object storage = field(loader, "entrypointStorage");
            Object adapters = field(loader, "adapterMap");
            Method add = null;
            for (Method m : storage.getClass().getDeclaredMethods()) if (m.getName().equals("add") && m.getParameterCount() == 4) add = m;
            if (add == null) throw new NoSuchMethodException("EntrypointStorage.add");
            add.setAccessible(true);
            Method keys = meta.getClass().getMethod("getEntrypointKeys");
            keys.setAccessible(true);
            for (Object key : (Collection<?>) keys.invoke(meta)) {
                Method list = meta.getClass().getMethod("getEntrypoints", String.class);
                list.setAccessible(true);
                for (Object entry : (Collection<?>) list.invoke(meta, key)) add.invoke(storage, mod, key, entry, adapters);
            }
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: entrypoints not noted (" + oneLine(e) + ")");
        }
    }

    /** Whether the jar at `jar` has client resources (an assets folder). */
    private static boolean hasAssets(Path jar) {
        try (ZipFile z = new ZipFile(jar.toFile())) {
            for (Enumeration<? extends ZipEntry> e = z.entries(); e.hasMoreElements(); ) {
                if (e.nextElement().getName().startsWith("assets/")) return true;
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    /** A class's own and inherited fields that aren't static, made accessible. */
    private static List<Field> fieldsOf(Class<?> c) {
        List<Field> out = new ArrayList<>();
        for (; c != null && c != Object.class; c = c.getSuperclass()) {
            for (Field f : c.getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers())) continue;
                try {
                    f.setAccessible(true);
                    out.add(f);
                } catch (Throwable ignored) {
                }
            }
        }
        return out;
    }

    /**
     * Minecraft locks ("freezes") its registries once it has started, so a mod that registers anything while it starts
     * (a block, an item, a recipe type) fails with "Registry is already frozen". This opens every built-in registry
     * for the time a mod's entrypoints run; closeRegistries locks them again.
     *
     * A frozen registry is the one boolean it has. Registries whose entries own their holder (blocks, items: the
     * holders in them say INTRUSIVE) also need their map of holders waiting to be registered back, which freezing set
     * to null (the registry's own plain Map field that is null; Fabric API's added fields are left alone). Returns,
     * for each registry opened: the registry, its frozen field, its waiting field (or null) and its value-to-holder
     * map (the IdentityHashMap).
     */
    static List<Object[]> openRegistries(ClassLoader knot) {
        List<Object[]> opened = new ArrayList<>();
        try {
            Object root;
            try {
                root = Class.forName("net.minecraft.core.registries.BuiltInRegistries", true, knot).getField("REGISTRY").get(null);
            } catch (ClassNotFoundException e) {
                root = Class.forName("net.minecraft.class_7923", true, knot).getField("field_41167").get(null);
            }
            for (Object registry : (Iterable<?>) root) {
                try {
                    Field frozen = null;
                    Field waiting = null;
                    Map<?, ?> byValue = null;
                    boolean intrusive = false;
                    for (Field f : fieldsOf(registry.getClass())) {
                        if (f.getName().startsWith("fabric")) continue;
                        if (f.getType() == boolean.class) {
                            frozen = f;
                        } else if (f.getType() == Map.class) {
                            Map<?, ?> m = (Map<?, ?>) f.get(registry);
                            if (m == null) {
                                waiting = f;
                            } else {
                                if (m instanceof java.util.IdentityHashMap) byValue = m;
                                if (!intrusive && !m.isEmpty()) intrusive = holdsIntrusive(m.values().iterator().next());
                            }
                        }
                    }
                    if (frozen == null || !frozen.getBoolean(registry)) continue;
                    if (intrusive && waiting != null) waiting.set(registry, new java.util.IdentityHashMap<>());
                    frozen.setBoolean(registry, false);
                    opened.add(new Object[] {registry, frozen, intrusive ? waiting : null, byValue});
                } catch (Throwable e) {
                    System.out.println("[ResinCraft] live mods: a registry stays locked (" + oneLine(e) + ")");
                }
            }
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: registries stay locked (" + oneLine(e) + ")");
        }
        return opened;
    }

    /** Whether a registry's holder says its value owns it (Holder.Reference.Type.INTRUSIVE). */
    private static boolean holdsIntrusive(Object holder) throws Exception {
        if (holder == null) return false;
        for (Field f : fieldsOf(holder.getClass())) {
            if (f.getType().isEnum() && "INTRUSIVE".equals(String.valueOf(f.get(holder)))) return true;
        }
        return false;
    }

    /**
     * Locks the registries openRegistries opened again. Minecraft's own freeze refuses a registry whose tags are
     * loaded, so its steps are done here: each new holder gets its value (the holder's Object field) and no tags
     * until the next reload (its Set field), the waiting map goes back to null, and the boolean is set.
     */
    static void closeRegistries(List<Object[]> opened) {
        int added = 0;
        for (Object[] o : opened) {
            try {
                Map<?, ?> byValue = (Map<?, ?>) o[3];
                if (byValue != null) {
                    for (Map.Entry<?, ?> e : byValue.entrySet()) {
                        Object holder = e.getValue();
                        if (holder == null) continue;
                        for (Field f : fieldsOf(holder.getClass())) {
                            if (f.getType() == Object.class && f.get(holder) == null) {
                                f.set(holder, e.getKey());
                                added++;
                            } else if (f.getType() == java.util.Set.class && f.get(holder) == null) {
                                f.set(holder, Collections.emptySet());
                            }
                        }
                    }
                }
                if (o[2] != null) ((Field) o[2]).set(o[0], null);
                ((Field) o[1]).setBoolean(o[0], true);
            } catch (Throwable e) {
                System.out.println("[ResinCraft] live mods: a registry didn't lock again (" + oneLine(e) + ")");
            }
        }
        if (added > 0) System.out.println("[ResinCraft] live mods: " + added + " things registered while the game runs");
    }

    /** Fabric API's key binding registry, under its names since 1.14 (null: this Fabric API has none). */
    private static Class<?> keyRegistry(ClassLoader knot) {
        for (String n : new String[] {
                "net.fabricmc.fabric.impl.client.keymapping.KeyMappingRegistryImpl",
                "net.fabricmc.fabric.impl.client.keybinding.KeyBindingRegistryImpl"}) {
            try {
                return Class.forName(n, true, knot);
            } catch (Throwable ignored) {
            }
        }
        return null;
    }

    private static boolean keysLate;

    /**
     * Fabric API refuses a key binding once the game's options exist ("GameOptions has already been initialised"),
     * which stops nearly every mod with a key from starting live. The refusal is taken out of its registry, once
     * (only that method's body changes, so any Java can do it); showKeys then puts the new keys into the options.
     */
    static synchronized void lateKeys(ClassLoader knot) {
        if (keysLate) return;
        keysLate = true;
        try {
            Class<?> registry = keyRegistry(knot);
            if (registry == null || instrumentation == null) return;
            java.io.InputStream in = knot.getResourceAsStream(registry.getName().replace('.', '/') + ".class");
            if (in == null) return;
            byte[] patched = withoutRefusal(knot, readAll(in));
            if (patched != null) {
                instrumentation.redefineClasses(new ClassDefinition(registry, patched));
                System.out.println("[ResinCraft] live mods: key bindings can be added while the game runs");
            }
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: key bindings stay as at the start (" + oneLine(e) + ")");
        }
    }

    /**
     * The class without its `throw new IllegalStateException("... already been initialised")` (from the NEW to the
     * ATHROW: the test before it then just falls through); null when it has none. ASM comes from the game.
     */
    static byte[] withoutRefusal(ClassLoader knot, byte[] bytes) throws Exception {
        Class<?> reader = Class.forName("org.objectweb.asm.ClassReader", true, knot);
        Class<?> writer = Class.forName("org.objectweb.asm.ClassWriter", true, knot);
        Class<?> visitor = Class.forName("org.objectweb.asm.ClassVisitor", true, knot);
        Class<?> nodeClass = Class.forName("org.objectweb.asm.tree.ClassNode", true, knot);
        Class<?> insn = Class.forName("org.objectweb.asm.tree.AbstractInsnNode", true, knot);
        Class<?> insns = Class.forName("org.objectweb.asm.tree.InsnList", true, knot);
        Object node = nodeClass.getConstructor().newInstance();
        Object r = reader.getConstructor(byte[].class).newInstance((Object) bytes);
        reader.getMethod("accept", visitor, int.class).invoke(r, node, 0);
        Method opcode = insn.getMethod("getOpcode"), next = insn.getMethod("getNext"), previous = insn.getMethod("getPrevious");
        Method remove = insns.getMethod("remove", insn);
        boolean changed = false;
        for (Object m : (List<?>) field(node, "methods")) {
            Object list = field(m, "instructions");
            for (Object i = insns.getMethod("getFirst").invoke(list); i != null; i = next.invoke(i)) {
                // LDC of the refusal's text.
                if ((Integer) opcode.invoke(i) != 18 || !String.valueOf(field(i, "cst")).contains("already been initiali")) continue;
                Object from = i, to = i;
                while (from != null && (Integer) opcode.invoke(from) != 187) from = previous.invoke(from);
                while (to != null && (Integer) opcode.invoke(to) != 191) to = next.invoke(to);
                if (from == null || to == null) continue;
                Object after = next.invoke(to);
                for (Object x = from; x != after; ) {
                    Object n = next.invoke(x);
                    remove.invoke(list, x);
                    x = n;
                }
                i = after;
                changed = true;
                if (i == null) break;
            }
        }
        if (!changed) return null;
        Object w = writer.getConstructor(int.class).newInstance(0);
        nodeClass.getMethod("accept", visitor).invoke(node, w);
        return (byte[]) writer.getMethod("toByteArray").invoke(w);
    }

    /**
     * Puts key bindings mods registered since the start into the game's options, as Fabric API does when the options
     * are made: the options' key array goes through the registry's `process`, and the key lookup is made again.
     */
    static void showKeys(ClassLoader knot) {
        try {
            Class<?> registry = keyRegistry(knot);
            if (registry == null) return;
            Method process = null;
            for (Method m : registry.getDeclaredMethods()) {
                if (m.getName().equals("process") && m.getParameterCount() == 1 && m.getParameterTypes()[0].isArray()) process = m;
            }
            if (process == null) return;
            Class<?> keys = process.getParameterTypes()[0];
            Object client;
            try {
                client = Class.forName("net.minecraft.client.Minecraft", true, knot).getMethod("getInstance").invoke(null);
            } catch (ClassNotFoundException e) {
                client = Class.forName("net.minecraft.class_310", true, knot).getMethod("method_1551").invoke(null);
            }
            // The options: the client's field whose class holds the array of all keys.
            for (Field f : client.getClass().getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers()) || f.getType().isPrimitive()) continue;
                f.setAccessible(true);
                Object options = f.get(client);
                if (options == null) continue;
                for (Field k : options.getClass().getDeclaredFields()) {
                    if (Modifier.isStatic(k.getModifiers()) || k.getType() != keys) continue;
                    k.setAccessible(true);
                    Object old = k.get(options);
                    process.setAccessible(true);
                    Object now = process.invoke(null, old);
                    if (java.lang.reflect.Array.getLength(now) == java.lang.reflect.Array.getLength(old)) return;
                    k.set(options, now);
                    // The lookup from pressed key to binding (KeyMapping.resetMapping; method_1426 before 26.1).
                    for (String name : new String[] {"resetMapping", "method_1426"}) {
                        try {
                            keys.getComponentType().getMethod(name).invoke(null);
                            break;
                        } catch (NoSuchMethodException ignored) {
                        }
                    }
                    System.out.println("[ResinCraft] live mods: " + (java.lang.reflect.Array.getLength(now) - java.lang.reflect.Array.getLength(old)) + " key bindings added");
                    return;
                }
            }
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: new key bindings show after a restart (" + oneLine(e) + ")");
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
    private static String applyMixins(ClassLoader knot, String id, List<String> configs, Set<String> widened, Set<String> changed) {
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

            Set<String> targets = new LinkedHashSet<>(widened);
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
                changed.add(c.getName());
            }
            if (!defs.isEmpty()) instrumentation.redefineClasses(defs.toArray(new ClassDefinition[0]));
            System.out.println("[ResinCraft] live mods: mixins of " + id + " applied (" + defs.size() + " loaded classes changed, "
                    + targets.size() + " targets)");
            return null;
        } catch (Throwable e) {
            return "fail\tmixin\t" + oneLine(e);
        }
    }

    /**
     * Adds the mod's access widener (the file at `file` in its jar) to Fabric's, so the classes it names are widened when
     * they're read from now on; returns those classes, for the loaded ones to be swapped in widened too.
     */
    private static Set<String> widen(ClassLoader knot, Path jar, String file) throws Exception {
        byte[] text;
        try (ZipFile z = new ZipFile(jar.toFile())) {
            ZipEntry e = z.getEntry(file);
            if (e == null) throw new IllegalStateException("no " + file + " in the mod");
            text = readAll(z.getInputStream(e));
        }
        Set<String> classes = new LinkedHashSet<>();
        for (String line : new String(text, StandardCharsets.UTF_8).split("\n")) {
            // "accessible class a/B", "mutable field a/B name desc", …: the third word is the class.
            String[] w = line.replaceAll("#.*", "").trim().split("\\s+");
            if (w.length >= 3 && !w[0].startsWith("accessWidener") && !w[0].startsWith("classTweaker")) classes.add(w[2].replace('/', '.'));
        }
        Class<?> fabric = Class.forName("net.fabricmc.loader.impl.FabricLoaderImpl", true, knot);
        Object loader = fabric.getField("INSTANCE").get(null);
        String namespace = "intermediary";
        try {
            Object launcher = Class.forName("net.fabricmc.loader.impl.launch.FabricLauncherBase", true, knot).getMethod("getLauncher").invoke(null);
            Object mappings = launcher.getClass().getMethod("getMappingConfiguration").invoke(launcher);
            Method ns;
            try {
                ns = mappings.getClass().getMethod("getRuntimeNamespace");
            } catch (NoSuchMethodException old) {
                ns = mappings.getClass().getMethod("getTargetNamespace");
            }
            namespace = (String) ns.invoke(mappings);
        } catch (Throwable ignored) {
        }
        BufferedReader in = new BufferedReader(new InputStreamReader(new java.io.ByteArrayInputStream(text), StandardCharsets.UTF_8));
        try {
            // Fabric Loader 0.17 and newer: class tweakers.
            Object tweaker = fabric.getMethod("getClassTweaker").invoke(loader);
            Class<?> reader = Class.forName("net.fabricmc.loader.impl.lib.classtweaker.api.ClassTweakerReader", true, knot);
            Class<?> visitor = Class.forName("net.fabricmc.loader.impl.lib.classtweaker.api.visitor.ClassTweakerVisitor", true, knot);
            Object r = reader.getMethod("create", visitor).invoke(null, tweaker);
            reader.getMethod("read", BufferedReader.class, String.class).invoke(r, in, namespace);
        } catch (NoSuchMethodException older) {
            Object widener = fabric.getMethod("getAccessWidener").invoke(loader);
            Class<?> reader = Class.forName("net.fabricmc.accesswidener.AccessWidenerReader", true, knot);
            Class<?> visitor = Class.forName("net.fabricmc.accesswidener.AccessWidenerVisitor", true, knot);
            Object r = reader.getConstructor(visitor).newInstance(widener);
            reader.getMethod("read", BufferedReader.class, String.class).invoke(r, in, namespace);
        }
        return classes;
    }

    private static byte[] readAll(java.io.InputStream in) throws java.io.IOException {
        try (java.io.InputStream i = in) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = i.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }

    private static final String MIXIN = "Lorg/spongepowered/asm/mixin/Mixin;";
    private static final String SHADOW = "Lorg/spongepowered/asm/mixin/Shadow;";
    private static final int PUTSTATIC = 179, PUTFIELD = 181;

    /**
     * The first of the mod's mixins (in its configs `configs`, in the jar at `jar`) that sets things up as objects of a
     * class the game has loaded are made, with why; null when none does. A field with a starting value, code added to a
     * constructor, and a static starting value only reach objects made from now on: the game's own (made at its start,
     * like the world renderer) never get them. When the mixins can't be read, that's the answer too.
     */
    private static String startupBound(ClassLoader knot, Path jar, List<String> configs) {
        Set<String> loaded = new HashSet<>();
        for (Class<?> c : instrumentation.getAllLoadedClasses()) if (c.getClassLoader() == knot) loaded.add(c.getName());
        return startupBound(knot, jar, configs, loaded);
    }

    /** startupBound, with the startup hooks to run once instead (see replay) added to `replays`. */
    static String startupBoundFor(ClassLoader knot, Path jar, List<String> configs, List<String> replays) {
        synchronized (REPLAYS) {
            REPLAYS.clear();
            String bound = startupBound(knot, jar, configs);
            replays.addAll(REPLAYS);
            return bound;
        }
    }

    /** startupBound with the loaded classes given (the test gives them). Gson and ASM come from the game. */
    static String startupBound(ClassLoader knot, Path jar, List<String> configs, Set<String> loaded) {
        try {
            Class<?> parser = Class.forName("com.google.gson.JsonParser", true, knot);
            Class<?> reader = Class.forName("org.objectweb.asm.ClassReader", true, knot);
            Class<?> nodeClass = Class.forName("org.objectweb.asm.tree.ClassNode", true, knot);
            Class<?> visitor = Class.forName("org.objectweb.asm.ClassVisitor", true, knot);
            try (ZipFile z = new ZipFile(jar.toFile())) {
                for (String cfg : configs) {
                    ZipEntry e = z.getEntry(cfg);
                    if (e == null) continue;
                    Object json = parser.getMethod("parseString", String.class).invoke(null, new String(readAll(z.getInputStream(e)), StandardCharsets.UTF_8));
                    Object pkg = jsonGet(json, "package");
                    if (pkg == null) continue;
                    String prefix = (String) call(pkg, "getAsString") + ".";
                    // The game is a client: "server" mixins aren't applied.
                    for (String list : new String[] {"mixins", "client"}) {
                        for (String m : jsonStrings(json, list)) {
                            ZipEntry ce = z.getEntry((prefix + m).replace('.', '/') + ".class");
                            if (ce == null) continue;
                            Object node = nodeClass.getConstructor().newInstance();
                            Object r = reader.getConstructor(byte[].class).newInstance((Object) readAll(z.getInputStream(ce)));
                            // No debug info or frames: only the annotations and instructions are looked at.
                            reader.getMethod("accept", visitor, int.class).invoke(r, node, 6);
                            if (!targetsLoaded(node, loaded)) continue;
                            String why = setsUpOnCreate(node);
                            // What a mixin sets up as objects are made only matters to objects that exist: AE2 gives
                            // dropped items a field, and at the title screen there are none.
                            if (why != null && (why.contains("static") || made(knot, targetsOf(node)))) return prefix + m + ": " + why;
                        }
                    }
                }
            }
            return null;
        } catch (Throwable e) {
            return "unreadable mixins: " + oneLine(e);
        }
    }

    /**
     * Whether an object of one of these classes (or of a class under one) exists right now, asked of the JVM itself: its
     * class histogram (the jcmd GC.class_histogram, which collects garbage first) lists every class with objects.
     * True when that can't be told.
     */
    static boolean made(ClassLoader knot, Set<String> targets) {
        if (instrumentation == null) return true;
        try {
            Object server = Class.forName("java.lang.management.ManagementFactory").getMethod("getPlatformMBeanServer").invoke(null);
            Class<?> nameType = Class.forName("javax.management.ObjectName");
            Object command = nameType.getConstructor(String.class).newInstance("com.sun.management:type=DiagnosticCommand");
            Method invoke = Class.forName("javax.management.MBeanServer").getMethod("invoke", nameType, String.class, Object[].class, String[].class);
            String text = (String) invoke.invoke(server, command, "gcClassHistogram", new Object[] {new String[0]}, new String[] {String[].class.getName()});
            Set<String> alive = new HashSet<>();
            for (String line : text.split("\n")) {
                String[] w = line.trim().split("\\s+");
                if (w.length >= 4 && w[0].endsWith(":") && !w[1].equals("0")) alive.add(w[3]);
            }
            if (alive.isEmpty()) return true;
            List<Class<?>> wanted = new ArrayList<>();
            Class<?>[] all = instrumentation.getAllLoadedClasses();
            for (Class<?> c : all) if (c.getClassLoader() == knot && targets.contains(c.getName())) wanted.add(c);
            for (Class<?> c : all) {
                if (!alive.contains(c.getName())) continue;
                for (Class<?> t : wanted) {
                    if (t.isAssignableFrom(c)) {
                        System.out.println("[ResinCraft] live mods: objects of " + c.getName() + " exist");
                        return true;
                    }
                }
            }
            return false;
        } catch (Throwable e) {
            return true;
        }
    }

    /** Whether a class the mixin (an ASM ClassNode) targets is loaded. */
    private static boolean targetsLoaded(Object node, Set<String> loaded) throws Exception {
        for (Object a : annotations(node)) {
            if (!MIXIN.equals(field(a, "desc"))) continue;
            List<?> values = (List<?>) field(a, "values");
            for (int i = 0; values != null && i + 1 < values.size(); i += 2) {
                String key = (String) values.get(i);
                if (!key.equals("value") && !key.equals("targets")) continue;
                for (Object t : (List<?>) values.get(i + 1)) {
                    String name = t instanceof String ? (String) t : (String) call(t, "getClassName");
                    if (loaded.contains(name.replace('/', '.'))) return true;
                }
            }
        }
        return false;
    }

    /** The game's one client object, under Minecraft's own name (from 26.1) and the intermediary one. */
    private static final Set<String> CLIENT = new HashSet<>(Arrays.asList("net.minecraft.client.Minecraft", "net.minecraft.class_310"));
    private static final String INJECT = "Lorg/spongepowered/asm/mixin/injection/Inject;";
    /** Handlers the last startupBound found that hook the client's constructor: `replay` runs them once instead. */
    private static final List<String> REPLAYS = new ArrayList<>();
    private static final String BOOTSTRAP = "net.minecraft.server.Bootstrap";
    private static final String CALLBACK_ONLY = "(Lorg/spongepowered/asm/mixin/injection/callback/CallbackInfo;)V";

    /** The classes a mixin (an ASM ClassNode) targets, with dots. */
    private static Set<String> targetsOf(Object node) throws Exception {
        Set<String> out = new LinkedHashSet<>();
        for (Object a : annotations(node)) {
            if (!MIXIN.equals(field(a, "desc"))) continue;
            List<?> values = (List<?>) field(a, "values");
            for (int i = 0; values != null && i + 1 < values.size(); i += 2) {
                String key = (String) values.get(i);
                if (!key.equals("value") && !key.equals("targets")) continue;
                for (Object t : (List<?>) values.get(i + 1)) {
                    out.add((t instanceof String ? (String) t : (String) call(t, "getClassName")).replace('/', '.'));
                }
            }
        }
        return out;
    }

    /**
     * Runs handlers a mod hooked into the client's constructor (JEI's "before the first resource reload") once, on the
     * client that exists: the constructor won't run again, and such a hook is how a mod sets itself up at the start.
     * Mixin merged each handler into the client class under its own name or `handler$…$name`; it gets a fresh
     * CallbackInfo, and nothing for the constructor's own arguments (they're gone).
     */
    static void replay(ClassLoader knot, List<String> handlers) throws Exception {
        if (handlers.isEmpty()) return;
        Object client;
        try {
            Class<?> type = Class.forName("net.minecraft.client.Minecraft", true, knot);
            try {
                client = type.getMethod("getInstance").invoke(null);
            } catch (NoSuchMethodException srg) {
                // Forge 1.20.1 runs on SRG names.
                client = type.getMethod("m_91087_").invoke(null);
            }
        } catch (ClassNotFoundException e) {
            client = Class.forName("net.minecraft.class_310", true, knot).getMethod("method_1551").invoke(null);
        }
        for (String handler : handlers) {
            // "class#name" is a static hook of that class; a bare name one of the client's.
            int hash = handler.indexOf('#');
            String name = handler.substring(hash + 1);
            Class<?> owner = hash < 0 ? client.getClass() : Class.forName(handler.substring(0, hash), true, knot);
            for (Method m : owner.getDeclaredMethods()) {
                if (!m.getName().equals(name) && !m.getName().endsWith("$" + name)) continue;
                Class<?>[] types = m.getParameterTypes();
                Object[] args = new Object[types.length];
                for (int i = 0; i < types.length; i++) {
                    if (types[i].getSimpleName().equals("CallbackInfo")) {
                        args[i] = types[i].getConstructor(String.class, boolean.class).newInstance(name, false);
                    } else if (types[i].isPrimitive()) {
                        args[i] = Array.get(Array.newInstance(types[i], 1), 0);
                    }
                }
                m.setAccessible(true);
                m.invoke(Modifier.isStatic(m.getModifiers()) ? null : client, args);
                System.out.println("[ResinCraft] live mods: ran the startup hook " + name);
                break;
            }
        }
    }

    /** What the mixin (an ASM ClassNode) sets up as objects are made, or null. */
    private static String setsUpOnCreate(Object node) throws Exception {
        String self = (String) field(node, "name");
        // An @Inject into the constructor of the client (there is one, and it exists) can be run once now instead.
        boolean client = CLIENT.containsAll(targetsOf(node));
        boolean bootstrap = targetsOf(node).equals(Collections.singleton(BOOTSTRAP));
        Set<String> shadows = new HashSet<>();
        for (Object f : (List<?>) field(node, "fields")) {
            for (Object a : annotations(f)) if (SHADOW.equals(field(a, "desc"))) shadows.add((String) field(f, "name"));
        }
        for (Object m : (List<?>) field(node, "methods")) {
            String name = (String) field(m, "name");
            int put = name.equals("<init>") ? PUTFIELD : name.equals("<clinit>") ? PUTSTATIC : -1;
            if (put >= 0) {
                Object[] insns = (Object[]) call(field(m, "instructions"), "toArray");
                for (int at = 0; at < insns.length; at++) {
                    Object insn = insns[at];
                    if (!insn.getClass().getSimpleName().equals("FieldInsnNode") || (int) call(insn, "getOpcode") != put) continue;
                    // "= null", "= 0", "= false": what the field holds anyway on objects made before the mixin.
                    int before = -1;
                    for (int i = at - 1; i >= 0 && before < 0; i--) before = (int) call(insns[i], "getOpcode");
                    if (before == 1 || before == 3 || before == 9 || before == 11 || before == 14) continue;
                    String f = (String) field(insn, "name");
                    if (self.equals(field(insn, "owner")) && !shadows.contains(f)) return (put == PUTFIELD ? "starting value of " : "static starting value of ") + f;
                }
            }
            // An injector into a constructor or static initializer: @Inject(method = "<init>"), @Redirect, …
            for (Object a : annotations(m)) {
                List<?> values = (List<?>) field(a, "values");
                for (int i = 0; values != null && i + 1 < values.size(); i += 2) {
                    if (!"method".equals(values.get(i))) continue;
                    Object v = values.get(i + 1);
                    for (Object target : v instanceof List ? (List<?>) v : Collections.singletonList(v)) {
                        String t = String.valueOf(target);
                        if (client && t.contains("<init>") && INJECT.equals(field(a, "desc"))) {
                            synchronized (REPLAYS) {
                                REPLAYS.add(name);
                            }
                            continue;
                        }
                        // The game's bootstrap ran once, long ago: a static hook in it (AE2 on Forge makes its
                        // blocks and reads its config there) is run once now instead.
                        if (bootstrap && INJECT.equals(field(a, "desc")) && (((Integer) field(m, "access")) & Modifier.STATIC) != 0) {
                            synchronized (REPLAYS) {
                                REPLAYS.add(BOOTSTRAP + "#" + name);
                            }
                        }
                        // A hook at a loaded class's static setup that only adds to what's there (AE2's sky effects on Forge
                        // 1.19): its class was set up long ago, so the hook is run once now instead.
                        if (t.contains("<clinit>") && INJECT.equals(field(a, "desc")) && targetsOf(node).size() == 1
                                && (((Integer) field(m, "access")) & Modifier.STATIC) != 0 && CALLBACK_ONLY.equals(field(m, "desc"))) {
                            synchronized (REPLAYS) {
                                REPLAYS.add(targetsOf(node).iterator().next() + "#" + name);
                            }
                            continue;
                        }
                        if (t.contains("<init>") || t.contains("<clinit>")) return name + " changes " + (t.contains("<clinit>") ? "a static initializer" : "a constructor");
                    }
                }
            }
        }
        return null;
    }

    /** An ASM node's annotations, visible and invisible. */
    private static List<Object> annotations(Object node) throws Exception {
        List<Object> all = new ArrayList<>();
        for (String f : new String[] {"visibleAnnotations", "invisibleAnnotations"}) {
            List<?> l = (List<?>) field(node, f);
            if (l != null) all.addAll(l);
        }
        return all;
    }

    /** A Gson object's member, or null. */
    private static Object jsonGet(Object json, String key) throws Exception {
        if (!(boolean) call(json, "isJsonObject")) return null;
        Object v = json.getClass().getMethod("get", String.class).invoke(json, key);
        return v == null || (boolean) call(v, "isJsonNull") ? null : v;
    }

    /** A Gson object's member that is a list of strings; empty when it isn't there. */
    private static List<String> jsonStrings(Object json, String key) throws Exception {
        List<String> out = new ArrayList<>();
        Object v = jsonGet(json, key);
        if (v == null || !(boolean) call(v, "isJsonArray")) return out;
        for (Object e : (Iterable<?>) v) out.add((String) call(e, "getAsString"));
        return out;
    }

    static void setField(Object o, String name, Object value) throws Exception {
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
    static Object field(Object o, String name) throws Exception {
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
    static Path copyOf(Path jar) throws Exception {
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
        int sep = name.indexOf("::");
        if (sep < 0) {
            Class<?> c = Class.forName(name, true, knot);
            Object o = c.getDeclaredConstructor().newInstance();
            Method m = c.getMethod(method);
            m.invoke(o);
            return;
        }
        // Fabric's default adapter also takes "Class::member": a method run as the entrypoint (static, or on a new
        // object of the class), else a static field holding the entrypoint object.
        Class<?> c = Class.forName(name.substring(0, sep), true, knot);
        String member = name.substring(sep + 2);
        for (Method m : c.getDeclaredMethods()) {
            if (!m.getName().equals(member) || m.getParameterCount() != 0) continue;
            m.setAccessible(true);
            Object target = null;
            if (!Modifier.isStatic(m.getModifiers())) {
                java.lang.reflect.Constructor<?> k = c.getDeclaredConstructor();
                k.setAccessible(true);
                target = k.newInstance();
            }
            m.invoke(target);
            return;
        }
        Field f = c.getDeclaredField(member);
        f.setAccessible(true);
        Object o = f.get(null);
        o.getClass().getMethod(method).invoke(o);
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
                for (Object phase : e.phasesOf(event)) {
                    Object[] ls = e.get(event, phase);
                    List<Object> keep = new ArrayList<>(ls.length);
                    for (Object l : ls) {
                        if (jars.contains(jarOf(l))) taken.add(new Object[] {event, phase, l});
                        else keep.add(l);
                    }
                    if (keep.size() != ls.length) {
                        e.set(event, phase, keep.toArray((Object[]) Array.newInstance(ls.getClass().getComponentType(), 0)));
                        changed = true;
                    }
                }
                if (changed) e.commit(event);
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
                    Object[] ls = e.get(event, t[1]);
                    Object[] more = (Object[]) Array.newInstance(ls.getClass().getComponentType(), ls.length + 1);
                    System.arraycopy(ls, 0, more, 0, ls.length);
                    more[ls.length] = t[2];
                    e.set(event, t[1], more);
                }
                e.commit(event);
            }
        }
    }

    /**
     * Fabric API's event internals (fabric-api-base), looked up in the game's class loader. Two layouts: up to
     * fabric-api-base 2.0 each phase keeps its own `listeners` array and `rebuildInvoker(total)` makes the invoker; from
     * 2.1 (Minecraft 26.3) the event keeps one `handlers` array, each phase owns `size` of it in `sortedPhases` order,
     * and `update()` makes the invoker. Callers hold the event's lock.
     */
    private static final class Events {
        final Collection<?> set;
        final Field lock;
        final Field phases;
        // Up to 2.0.
        final Field listeners;
        final Method rebuild;
        // From 2.1.
        final Field handlers;
        final Field sorted;
        final Field size;
        final Method update;

        Events(ClassLoader knot) throws Exception {
            Class<?> factory = Class.forName("net.fabricmc.fabric.impl.base.event.EventFactoryImpl", true, knot);
            Class<?> event = Class.forName("net.fabricmc.fabric.impl.base.event.ArrayBackedEvent", true, knot);
            Class<?> phase = Class.forName("net.fabricmc.fabric.impl.base.event.EventPhaseData", true, knot);
            set = (Collection<?>) open(factory.getDeclaredField("ARRAY_BACKED_EVENTS")).get(null);
            lock = open(event.getDeclaredField("lock"));
            phases = open(event.getDeclaredField("phases"));
            Field ls = field(phase, "listeners");
            if (ls != null) {
                listeners = ls;
                rebuild = event.getDeclaredMethod("rebuildInvoker", int.class);
                rebuild.setAccessible(true);
                handlers = sorted = size = null;
                update = null;
            } else {
                listeners = null;
                rebuild = null;
                handlers = open(event.getDeclaredField("handlers"));
                sorted = open(event.getDeclaredField("sortedPhases"));
                size = open(phase.getDeclaredField("size"));
                update = event.getDeclaredMethod("update");
                update.setAccessible(true);
            }
        }

        private static Field field(Class<?> c, String name) {
            try {
                return open(c.getDeclaredField(name));
            } catch (NoSuchFieldException e) {
                return null;
            }
        }

        /** The event's phases, in the order their listeners run (from 2.1; any order before, which nothing relies on). */
        List<Object> phasesOf(Object event) throws Exception {
            if (listeners != null) return new ArrayList<>(((Map<?, ?>) phases.get(event)).values());
            return new ArrayList<>((List<?>) sorted.get(event));
        }

        /** Where `phase`'s listeners start in the event's one array (from 2.1). */
        private int start(Object event, Object phase) throws Exception {
            int at = 0;
            for (Object p : (List<?>) sorted.get(event)) {
                if (p == phase) return at;
                at += size.getInt(p);
            }
            throw new IllegalStateException("phase not in event");
        }

        /** A copy of `phase`'s listeners. */
        Object[] get(Object event, Object phase) throws Exception {
            if (listeners != null) return (Object[]) listeners.get(phase);
            Object[] all = (Object[]) handlers.get(event);
            int from = start(event, phase);
            return Arrays.copyOfRange(all, from, from + size.getInt(phase));
        }

        /** Puts `ls` in as `phase`'s listeners; `commit` then makes the invoker. */
        void set(Object event, Object phase, Object[] ls) throws Exception {
            if (listeners != null) {
                listeners.set(phase, ls);
                return;
            }
            Object[] all = (Object[]) handlers.get(event);
            int from = start(event, phase);
            int had = size.getInt(phase);
            Object[] next = (Object[]) Array.newInstance(all.getClass().getComponentType(), all.length - had + ls.length);
            System.arraycopy(all, 0, next, 0, from);
            System.arraycopy(ls, 0, next, from, ls.length);
            System.arraycopy(all, from + had, next, from + ls.length, all.length - from - had);
            size.setInt(phase, ls.length);
            handlers.set(event, next);
        }

        /** Makes the event's invoker from its listeners now. */
        void commit(Object event) throws Exception {
            if (listeners == null) {
                update.invoke(event);
                return;
            }
            int total = 0;
            for (Object p : ((Map<?, ?>) phases.get(event)).values()) total += ((Object[]) listeners.get(p)).length;
            rebuild.invoke(event, total);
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
                for (Object phase : e.phasesOf(event)) {
                    Object[] ls = e.get(event, phase);
                    Class<?> type = ls.getClass().getComponentType();
                    if (!type.isInterface()) continue;
                    Object[] next = ls.clone();
                    boolean here = false;
                    for (int i = 0; i < ls.length; i++) {
                        String jar = jarOf(ls[i]);
                        if (jar == null || !jars.contains(jar) || GUARDED.containsKey(ls[i])) continue;
                        next[i] = wrap(knot, type, ls[i], jar, key);
                        here = true;
                    }
                    if (here) e.set(event, phase, next);
                    changed |= here;
                }
                if (changed) e.commit(event);
            }
        }
    }

    private static final String[] CONNECTION = {"getConnection", "method_1562"};
    private static final String[] LEVELS = {"getAllLevels", "method_3738"};

    /**
     * Fabric's events that fire once, long before a mod is added live: the client started; the open world's server
     * started and loaded its worlds; the player joined it. Mods set themselves up in them (JEI makes its configs and
     * starts listening as the client starts), so the mod's own listeners get them now, once, as at a start. They're
     * guarded by now: one that fails turns the mod off.
     */
    static void lateEvents(ClassLoader knot, String key) {
        Set<String> jars = jarsOf(key);
        try {
            Events e = new Events(knot);
            Object mc = World.client(knot);
            String client = "net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents";
            fireMine(knot, e, jars, client, "CLIENT_STARTED", mc);
            Object server = World.server(mc);
            if (server != null) {
                String life = "net.fabricmc.fabric.api.event.lifecycle.v1.";
                // The server's own thread, where they ran at its start.
                ((java.util.concurrent.Executor) server).execute(() -> {
                    try {
                        fireMine(knot, e, jars, life + "ServerLifecycleEvents", "SERVER_STARTING", server);
                        fireMine(knot, e, jars, life + "ServerLifecycleEvents", "SERVER_STARTED", server);
                        for (Object level : (Iterable<?>) World.callAny(server, LEVELS)) {
                            fireMine(knot, e, jars, life + "ServerWorldEvents", "LOAD", server, level);
                        }
                    } catch (Throwable t) {
                        System.out.println("[ResinCraft] live mods: server start events not sent (" + oneLine(t) + ")");
                    }
                });
            }
            Object handler = World.callAny(mc, CONNECTION);
            if (handler != null) {
                String play = "net.fabricmc.fabric.api.client.networking.v1.";
                fireMine(knot, e, jars, play + "ClientPlayConnectionEvents", "INIT", handler, mc);
                Object sender = null;
                try {
                    sender = Class.forName(play + "ClientPlayNetworking", true, knot).getMethod("getSender").invoke(null);
                } catch (Throwable older) {
                    // A Fabric API without it: JOIN is left out.
                }
                if (sender != null) fireMine(knot, e, jars, play + "ClientPlayConnectionEvents", "JOIN", handler, sender, mc);
            }
        } catch (Throwable t) {
            System.out.println("[ResinCraft] live mods: start events not sent (" + oneLine(t) + ")");
        }
    }

    /** The listeners from `jars` of the event in `holder`'s static field `name`, called with `args`. */
    private static void fireMine(ClassLoader knot, Events e, Set<String> jars, String holder, String name, Object... args) throws Exception {
        Object event;
        try {
            event = Class.forName(holder, true, knot).getField(name).get(null);
        } catch (ClassNotFoundException | NoSuchFieldException absent) {
            return;
        }
        int sent = 0;
        for (Object phase : e.phasesOf(event)) {
            Object[] ls = e.get(event, phase);
            Method call = null;
            for (Method m : ls.getClass().getComponentType().getMethods()) {
                if (Modifier.isAbstract(m.getModifiers()) && m.getParameterCount() == args.length) call = m;
            }
            if (call == null) continue;
            call.setAccessible(true);
            for (Object l : ls) {
                if (!jars.contains(jarOf(l))) continue;
                call.invoke(l, args);
                sent++;
            }
        }
        if (sent > 0) System.out.println("[ResinCraft] live mods: " + name + " sent to " + sent + " listeners");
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

    static String onGame(Object game, Task task) throws Exception {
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
