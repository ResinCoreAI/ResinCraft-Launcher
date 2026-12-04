package net.resincraft.livemods;

import java.lang.instrument.ClassDefinition;
import java.lang.instrument.Instrumentation;
import java.lang.module.Configuration;
import java.lang.module.ModuleFinder;
import java.lang.module.ResolvedModule;
import java.lang.reflect.AccessibleObject;
import java.lang.reflect.Array;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Live mods on NeoForge (1.21+, FancyModLoader 4 and later): adds a mod to a running game the way NeoForge adds the
 * mods it finds at the start, one step after the other, for that one mod.
 *
 * - The jar is read by FML's own reader (its neoforge.mods.toml, its classes scanned for @Mod and
 *   @EventBusSubscriber) and gets a module layer of its own on top of the game's, since a layer can't take another
 *   module once made. That module is given to the game's own class loader, which is told about its packages: the mod's
 *   classes then load like every other mod's (same transformers), Minecraft's classes can call into them (mixins do),
 *   and Mixin finds the mod's mixin classes where it looks for all of them.
 * - Its containers join FML's mod lists (mods that look themselves or each other up find them, and NeoForge makes
 *   the mod's resource pack from that list), then get what NeoForge sends every mod while it starts, in its order:
 *   construction, the registry events (the registries are opened for it and locked again), its configs, common and
 *   client setup, the client's registration events, the messages between mods, load complete. Then the resources are
 *   reloaded, which sends the reload-time events (models, textures, shaders) to every mod, this one included.
 * - A mod with access transformers or mixins changes Minecraft's own classes. Its access transformers join FML's and
 *   its mixin configs Mixin's (made to select them although the game started long ago); every class the game has
 *   loaded that they name is then run through the game's whole transformer chain again and swapped in. That needs a
 *   JetBrains Runtime with -XX:+AllowEnhancedClassRedefinition (the launcher's live mixin mods), and a mod whose
 *   mixins set things up as objects are made gets the restart, as on Fabric.
 *
 * Core mods and bundled jars get the restart, for now. All FML and NeoForge classes are reached by name: the agent is
 * on the plain class path and they live in module layers above it.
 */
final class Neo {
    private static final Set<String> ADDED = new HashSet<>();
    /** The layer of the mod added last: the next one goes on top of it. */
    private static ModuleLayer top;

    private Neo() {}

    /** The game's class loader (the render thread's), when this is a NeoForge game that has started; else null. */
    static ClassLoader game() {
        for (Thread t : Thread.getAllStackTraces().keySet()) {
            if (!"Render thread".equals(t.getName())) continue;
            ClassLoader cl = t.getContextClassLoader();
            if (cl == null) return null;
            try {
                Class.forName("net.neoforged.fml.ModList", false, cl);
                return cl;
            } catch (Throwable e) {
                return null;
            }
        }
        return null;
    }

    static String handle(ClassLoader cl, String[] f) throws Exception {
        Object mc = stat(cls(cl, "net.minecraft.client.Minecraft"), "getInstance");
        if (mc == null || stat(cls(cl, "net.neoforged.fml.ModList"), "get") == null) return "fail\tnot-ready";
        if (!"add".equals(f[1])) return "fail\tneeds-start\tNeoForge mods can only be added while the game runs";
        return Agent.onGame(mc, () -> add(cl, mc, f[2]));
    }

    private static String add(ClassLoader cl, Object mc, String path) throws Exception {
        String key = Agent.norm(path);
        Object modList = stat(cls(cl, "net.neoforged.fml.ModList"), "get");
        List<Object> containers = new ArrayList<>();
        String name = Paths.get(path).getFileName().toString();
        try {
            Path copy = Agent.copyOf(Paths.get(path));
            // FML's reader: the jar's contents, then its mods.toml.
            Object contents = stat(cls(cl, "cpw.mods.jarhandling.JarContents"), "of", copy);
            Object attrs = get(cls(cl, "net.neoforged.neoforgespi.locating.ModFileDiscoveryAttributes"), null, "DEFAULT");
            Object modFile = stat(cls(cl, "net.neoforged.fml.loading.moddiscovery.readers.JarModsDotTomlModFileReader"), "createModFile", contents, attrs);
            if (modFile == null) return "fail\tneeds-start\tnot a NeoForge mod";
            if (!"MOD".equals(String.valueOf(call(modFile, "getType")))) return "fail\tneeds-start\ta library, not a mod";
            if (!Boolean.TRUE.equals(call(modFile, "identifyMods"))) return "fail\tneeds-start\tits neoforge.mods.toml can't be read";
            List<?> infos = (List<?>) call(modFile, "getModInfos");
            if (infos.isEmpty()) return "fail\tneeds-start\tno mod in it";
            for (Object info : infos) {
                String id = (String) call(info, "getModId");
                if (Boolean.TRUE.equals(call(modList, "isLoaded", id))) return "fail\tloaded";
                name = id;
            }
            for (Object info : infos) {
                for (Object dep : (List<?>) call(info, "getDependencies")) {
                    String on = (String) call(dep, "getModId");
                    if ("REQUIRED".equals(String.valueOf(call(dep, "getType"))) && !Boolean.TRUE.equals(call(modList, "isLoaded", on))) {
                        return "fail\tneeds\t" + on;
                    }
                }
            }
            if (!((Collection<?>) call(modFile, "getCoreMods")).isEmpty()) return "fail\tneeds-start\tit has core mods";
            List<String> mixins = new ArrayList<>();
            for (Object m : (Collection<?>) call(modFile, "getMixinConfigs")) mixins.add((String) call(m, "config"));
            List<Path> transformers = new ArrayList<>();
            for (Object t : (Collection<?>) call(modFile, "getAccessTransformers")) transformers.add((Path) t);
            // Changing Minecraft's own classes needs the JetBrains Runtime's redefinition: without it, nothing is touched.
            boolean changes = !mixins.isEmpty() || !transformers.isEmpty();
            if (changes && !Agent.enhanced()) return "fail\tneeds-jbr";
            List<String> replays = new ArrayList<>();
            if (!mixins.isEmpty()) {
                String bound = Agent.startupBoundFor(cl, copy, mixins, replays);
                if (bound != null) return "fail\tneeds-start\t" + bound;
            }

            call(modFile, "identifyLanguage");
            Object scan = call(make(cls(cl, "net.neoforged.fml.loading.modscan.Scanner"), modFile), "scan");
            call(modFile, "setScanResult", scan, null);

            ModuleLayer layer = join(cl, call(modFile, "getSecureJar"));
            if (changes) {
                String failed = change(cl, modFile, name, mixins, transformers);
                if (failed != null) return failed;
                Agent.replay(cl, replays);
            }
            for (Object info : infos) {
                containers.add(call(call(info, "getLoader"), "loadMod", info, scan, layer));
            }
            enlist(cl, modList, modFile, infos, containers, scan);
            synchronized (ADDED) {
                ADDED.add(key);
            }

            start(cl, mc, containers);
            System.out.println("[ResinCraft] live mods: " + name + " started on NeoForge");
            call(mc, "reloadResourcePacks");
            System.out.println("[ResinCraft] live mods: resources reloading");
            return "ok";
        } catch (Throwable e) {
            System.err.println("[ResinCraft] live mods: " + name + " failed to start");
            Throwable t = e instanceof InvocationTargetException && e.getCause() != null ? e.getCause() : e;
            t.printStackTrace();
            return "fail\tstart\t" + oneLine(t);
        }
    }

    /**
     * A module layer for one jar on top of the game's (or of the mod added before), its module given to the game's own
     * class loader. That loader keeps which package is which module's, the modules it reads classes from, and the
     * configuration it finds them in: the new module joins all three. Every module of the layers below is made to read
     * the new one (they were resolved before it existed), so Minecraft's code can call into the mod.
     */
    private static ModuleLayer join(ClassLoader cl, Object secureJar) throws Exception {
        ModuleLayer below = top != null ? top : (ModuleLayer) stat(cls(cl, "net.neoforged.fml.loading.FMLLoader"), "getGameLayer");
        Class<?> jarType = cls(cl, "cpw.mods.jarhandling.SecureJar");
        Object jars = Array.newInstance(jarType, 1);
        Array.set(jars, 0, secureJar);
        ModuleFinder finder = (ModuleFinder) statExact(cls(cl, "cpw.mods.cl.JarModuleFinder"), "of", new Class<?>[] {jars.getClass()}, jars);
        String name = (String) call(secureJar, "name");
        Configuration cf = below.configuration().resolveAndBind(finder, ModuleFinder.of(), Collections.singleton(name));
        ResolvedModule resolved = cf.findModule(name).orElseThrow(() -> new IllegalStateException("module " + name + " not resolved"));

        Class<?> loaderType = cl.getClass();
        while (!loaderType.getName().equals("cpw.mods.cl.ModuleClassLoader")) loaderType = loaderType.getSuperclass();
        @SuppressWarnings("unchecked")
        Map<String, Object> packages = (Map<String, Object>) get(loaderType, cl, "packageLookup");
        @SuppressWarnings("unchecked")
        Map<String, Object> roots = (Map<String, Object>) get(loaderType, cl, "resolvedRoots");
        for (String p : resolved.reference().descriptor().packages()) {
            if (packages.containsKey(p)) throw new IllegalStateException("its package " + p + " is another mod's");
        }
        ModuleLayer layer = ModuleLayer.defineModules(cf, Collections.singletonList(below), m -> cl).layer();
        for (String p : resolved.reference().descriptor().packages()) packages.put(p, resolved);
        roots.put(name, resolved.reference());
        fieldOf(loaderType, "configuration").set(cl, cf);

        Module mine = layer.findModule(name).orElseThrow(() -> new IllegalStateException("module " + name + " not defined"));
        Instrumentation inst = Agent.instrumentation();
        for (ModuleLayer l = below; l != null; l = l.parents().isEmpty() ? null : l.parents().get(0)) {
            if (l == ModuleLayer.boot()) break;
            for (Module m : l.modules()) {
                if (m.canRead(mine)) continue;
                inst.redefineModule(m, Collections.singleton(mine), Collections.emptyMap(), Collections.emptyMap(), Collections.emptySet(), Collections.emptyMap());
            }
        }
        top = layer;
        return layer;
    }

    /**
     * The mod's changes to classes the game has loaded: its access transformers join FML's, its mixin configs Mixin's,
     * and each loaded class they name is transformed again from its file by the game's whole chain (access
     * transformers, core mods, every mod's mixins) and swapped in, all at once. Null when done, else the failure to
     * answer.
     */
    private static String change(ClassLoader cl, Object modFile, String id, List<String> configs, List<Path> transformers) {
        try {
            Set<String> targets = new LinkedHashSet<>();
            Class<?> fml = cls(cl, "net.neoforged.fml.loading.FMLLoader");
            for (Path t : transformers) {
                stat(fml, "addAccessTransformer", t, modFile);
                for (String line : Files.readAllLines(t, StandardCharsets.UTF_8)) {
                    int hash = line.indexOf('#');
                    String[] words = (hash < 0 ? line : line.substring(0, hash)).trim().split("\\s+");
                    if (words.length >= 2) targets.add(words[1]);
                }
            }
            if (!configs.isEmpty()) {
                Class<?> mixins = cls(cl, "org.spongepowered.asm.mixin.Mixins");
                Class<?> iConfig = cls(cl, "org.spongepowered.asm.mixin.extensibility.IMixinConfig");
                Class<?> envClass = cls(cl, "org.spongepowered.asm.mixin.MixinEnvironment");
                for (String c : configs) mixins.getMethod("addConfiguration", String.class).invoke(null, c);
                List<Object> mine = new ArrayList<>();
                for (Object cfg : (Collection<?>) mixins.getMethod("getConfigs").invoke(null)) {
                    if (!configs.contains((String) call(cfg, "getName"))) continue;
                    Object config = call(cfg, "getConfig");
                    // A required config whose targets are loaded already is refused ("loaded too early"); one that isn't
                    // required only logs that and keeps the target, which the swap below then changes.
                    Agent.setField(config, "requiredValue", Boolean.FALSE);
                    Agent.setField(config, "required", false);
                    mine.add(config);
                }
                if (mine.size() < configs.size()) return "fail\tmixin\tconfig not found";
                // Mixin only selects new configs before it transformed anything; its own select does it now.
                Object env = envClass.getMethod("getCurrentEnvironment").invoke(null);
                Object transformer = envClass.getMethod("getActiveTransformer").invoke(env);
                Object processor = Agent.field(transformer, "processor");
                Method select = processor.getClass().getDeclaredMethod("select", envClass);
                select.setAccessible(true);
                synchronized (processor) {
                    select.invoke(processor, Agent.field(processor, "currentEnvironment"));
                }
                for (Object config : mine) {
                    for (Object t : (Set<?>) iConfig.getMethod("getTargets").invoke(config)) targets.add(((String) t).replace('/', '.'));
                }
            }
            Method bytes = reach(cl.getClass().getDeclaredMethod("buildTransformedClassNodeFor", String.class, String.class), cl.getClass());
            List<ClassDefinition> defs = new ArrayList<>();
            for (Class<?> c : Agent.instrumentation().getAllLoadedClasses()) {
                if (c.getClassLoader() != cl || !targets.contains(c.getName())) continue;
                defs.add(new ClassDefinition(c, (byte[]) bytes.invoke(cl, c.getName(), "classloading")));
            }
            if (!defs.isEmpty()) Agent.instrumentation().redefineClasses(defs.toArray(new ClassDefinition[0]));
            System.out.println("[ResinCraft] live mods: " + id + " changed " + defs.size() + " loaded classes (" + configs.size() + " mixin configs, "
                    + transformers.size() + " access transformers, " + targets.size() + " targets)");
            return null;
        } catch (Throwable e) {
            Throwable t = e instanceof InvocationTargetException && e.getCause() != null ? e.getCause() : e;
            t.printStackTrace();
            return "fail\tmixin\t" + oneLine(t);
        }
    }

    /** Puts the mod file and its containers in FML's lists (ModList and the loading list), as copies with them added. */
    private static void enlist(ClassLoader cl, Object modList, Object modFile, List<?> infos, List<Object> containers, Object scan) throws Exception {
        Object fileInfo = call(modFile, "getModFileInfo");
        Class<?> listType = modList.getClass();
        append(listType, modList, "modFiles", Collections.singletonList(fileInfo));
        append(listType, modList, "sortedList", infos);
        append(listType, modList, "mods", containers);
        append(listType, modList, "sortedContainers", containers);
        Map<String, Object> byId = new LinkedHashMap<>();
        Map<String, Object> fileById = new LinkedHashMap<>();
        for (int i = 0; i < containers.size(); i++) {
            String id = (String) call(containers.get(i), "getModId");
            byId.put(id, containers.get(i));
            fileById.put(id, fileInfo);
        }
        put(listType, modList, "indexedMods", byId);
        put(listType, modList, "fileById", fileById);
        // The scan data of every mod is gathered once and kept: this mod's joins it (JEI and others look plugins up there).
        Object all = get(listType, modList, "modFileScanData");
        if (all != null) append(listType, modList, "modFileScanData", Collections.singletonList(scan));

        // NeoForge found every mod's resource pack once, at the start, and its pack finder reads that map on each reload.
        Class<?> packLoader = cls(cl, "net.neoforged.neoforge.resource.ResourcePackLoader");
        @SuppressWarnings("unchecked")
        Map<Object, Object> packs = (Map<Object, Object>) get(packLoader, null, "modResourcePacks");
        if (packs != null) packs.put(modFile, stat(packLoader, "createPackForMod", fileInfo));

        Object loading = stat(cls(cl, "net.neoforged.fml.loading.FMLLoader"), "getLoadingModList");
        if (loading != null) {
            append(loading.getClass(), loading, "modFiles", Collections.singletonList(fileInfo));
            append(loading.getClass(), loading, "sortedList", infos);
            put(loading.getClass(), loading, "fileById", fileById);
        }
    }

    /** What NeoForge sends every mod while the game starts, sent to these containers alone, in its order. */
    private static void start(ClassLoader cl, Object mc, List<Object> containers) throws Exception {
        String life = "net.neoforged.fml.event.lifecycle.";
        Object context = stat(cls(cl, "net.neoforged.fml.ModLoadingContext"), "get");
        for (Object c : containers) {
            call(context, "setActiveContainer", c);
            try {
                call(c, "constructMod");
            } finally {
                call(context, "setActiveContainer", (Object) null);
            }
        }
        dispatch(cl, containers, life + "FMLConstructModEvent");

        // Registries: opened, each registry's event in NeoForge's order, locked again.
        Class<?> gameData = cls(cl, "net.neoforged.neoforge.registries.GameData");
        Object root = get(cls(cl, "net.minecraft.core.registries.BuiltInRegistries"), null, "REGISTRY");
        Class<?> keyType = cls(cl, "net.minecraft.resources.ResourceKey");
        Class<?> registerEvent = cls(cl, "net.neoforged.neoforge.registries.RegisterEvent");
        stat(gameData, "unfreezeData");
        try {
            for (Object name : (Collection<?>) stat(gameData, "getRegistrationOrder")) {
                Object registry = call(root, "get", name);
                if (registry == null) continue;
                Object event = make(registerEvent, stat(keyType, "createRegistryKey", name), registry);
                for (Object c : containers) call(c, "acceptEvent", event);
            }
        } finally {
            stat(gameData, "freezeData");
        }
        for (Object c : containers) send(cl, c, "net.neoforged.neoforge.event.BlockEntityTypeAddBlocksEvent");

        // Its client and common configs (startup ones load as they're registered, server ones with a world).
        Class<?> tracker = cls(cl, "net.neoforged.fml.config.ConfigTracker");
        Object byMod = get(tracker, get(tracker, null, "INSTANCE"), "configsByMod");
        Object configDir = call(get(cls(cl, "net.neoforged.fml.loading.FMLPaths"), null, "CONFIGDIR"), "get");
        for (Object c : containers) {
            Object list = ((Map<?, ?>) byMod).get(call(c, "getModId"));
            if (list == null) continue;
            for (Object config : new ArrayList<>((List<?>) list)) {
                String type = String.valueOf(call(config, "getType"));
                if (type.equals("CLIENT") || type.equals("COMMON")) stat(tracker, "openConfig", config, configDir, null);
            }
        }

        dispatch(cl, containers, life + "FMLCommonSetupEvent");
        dispatch(cl, containers, life + "FMLClientSetupEvent");

        // The client's registration events that only add to what's there.
        Object options = get(mc.getClass(), mc, "options");
        Class<?> keyEvent = cls(cl, "net.neoforged.neoforge.client.event.RegisterKeyMappingsEvent");
        Object keys = make(keyEvent, options);
        Object reloads = make(cls(cl, "net.neoforged.neoforge.client.event.RegisterClientReloadListenersEvent"), call(mc, "getResourceManager"));
        for (Object c : containers) {
            call(c, "acceptEvent", keys);
            call(c, "acceptEvent", reloads);
            send(cl, c, "net.neoforged.neoforge.client.event.EntityRenderersEvent$RegisterLayerDefinitions");
            send(cl, c, "net.neoforged.neoforge.client.event.EntityRenderersEvent$RegisterRenderers");
        }

        dispatch(cl, containers, life + "InterModEnqueueEvent");
        dispatch(cl, containers, life + "InterModProcessEvent");
        dispatch(cl, containers, life + "FMLLoadCompleteEvent");
    }

    /** One of the lifecycle events (made of the container and a work queue): sent, then the work it queued is run. */
    private static void dispatch(ClassLoader cl, List<Object> containers, String event) throws Exception {
        Object queue = make(cls(cl, "net.neoforged.fml.DeferredWorkQueue"), event.substring(event.lastIndexOf('.') + 1));
        for (Object c : containers) call(c, "acceptEvent", make(cls(cl, event), c, queue));
        call(queue, "runTasks");
    }

    /** An event with no arguments, to one container. */
    private static void send(ClassLoader cl, Object container, String event) throws Exception {
        call(container, "acceptEvent", make(cls(cl, event)));
    }

    // ---------- Reaching into the game ----------

    static Class<?> cls(ClassLoader cl, String name) throws ClassNotFoundException {
        return Class.forName(name, true, cl);
    }

    /** Makes `o` reachable; a module that isn't open (ModLauncher's) is opened to the agent first. */
    private static <T extends AccessibleObject> T reach(T o, Class<?> owner) {
        try {
            o.setAccessible(true);
        } catch (RuntimeException e) {
            Instrumentation inst = Agent.instrumentation();
            Module m = owner.getModule();
            inst.redefineModule(m, Collections.emptySet(), Collections.emptyMap(), Collections.singletonMap(owner.getPackageName(), Collections.singleton(Neo.class.getModule())), Collections.emptySet(), Collections.emptyMap());
            o.setAccessible(true);
        }
        return o;
    }

    private static boolean fits(Class<?>[] params, Object[] args) {
        if (params.length != args.length) return false;
        for (int i = 0; i < params.length; i++) {
            if (args[i] == null) {
                if (params[i].isPrimitive()) return false;
            } else if (!wrap(params[i]).isInstance(args[i])) {
                return false;
            }
        }
        return true;
    }

    private static Class<?> wrap(Class<?> c) {
        if (!c.isPrimitive()) return c;
        if (c == boolean.class) return Boolean.class;
        if (c == int.class) return Integer.class;
        if (c == long.class) return Long.class;
        if (c == double.class) return Double.class;
        if (c == float.class) return Float.class;
        if (c == char.class) return Character.class;
        if (c == byte.class) return Byte.class;
        return Short.class;
    }

    private static Method find(Class<?> type, String name, Object[] args, boolean isStatic) throws NoSuchMethodException {
        for (Class<?> c = type; c != null; c = c.getSuperclass()) {
            for (Method m : c.getDeclaredMethods()) {
                if (m.getName().equals(name) && Modifier.isStatic(m.getModifiers()) == isStatic && fits(m.getParameterTypes(), args)) return reach(m, c);
            }
        }
        for (Method m : type.getMethods()) {
            if (m.getName().equals(name) && Modifier.isStatic(m.getModifiers()) == isStatic && fits(m.getParameterTypes(), args)) return reach(m, m.getDeclaringClass());
        }
        throw new NoSuchMethodException(type.getName() + "." + name + "/" + args.length);
    }

    static Object call(Object target, String name, Object... args) throws Exception {
        return invoke(find(target.getClass(), name, args, false), target, args);
    }

    static Object stat(Class<?> type, String name, Object... args) throws Exception {
        return invoke(find(type, name, args, true), null, args);
    }

    /** A static method by its exact parameter types (for a varargs one, whose array would be taken for the arguments). */
    private static Object statExact(Class<?> type, String name, Class<?>[] params, Object... args) throws Exception {
        return invoke(reach(type.getDeclaredMethod(name, params), type), null, args);
    }

    private static Object invoke(Method m, Object target, Object[] args) throws Exception {
        try {
            return m.invoke(target, args);
        } catch (InvocationTargetException e) {
            if (e.getCause() instanceof Exception) throw (Exception) e.getCause();
            throw e;
        }
    }

    static Object make(Class<?> type, Object... args) throws Exception {
        for (Constructor<?> c : type.getDeclaredConstructors()) {
            if (!fits(c.getParameterTypes(), args)) continue;
            try {
                return reach(c, type).newInstance(args);
            } catch (InvocationTargetException e) {
                if (e.getCause() instanceof Exception) throw (Exception) e.getCause();
                throw e;
            }
        }
        throw new NoSuchMethodException(type.getName() + ".<init>/" + args.length);
    }

    private static Field fieldOf(Class<?> type, String name) throws NoSuchFieldException {
        for (Class<?> c = type; c != null; c = c.getSuperclass()) {
            try {
                return reach(c.getDeclaredField(name), c);
            } catch (NoSuchFieldException ignored) {
            }
        }
        throw new NoSuchFieldException(type.getName() + "." + name);
    }

    static Object get(Class<?> type, Object target, String name) throws Exception {
        return fieldOf(type, name).get(target);
    }

    /** Replaces a list field by a copy with `more` added (the lists FML keeps are often unmodifiable). */
    private static void append(Class<?> type, Object target, String name, Collection<?> more) throws Exception {
        Field f = fieldOf(type, name);
        Collection<?> old = (Collection<?>) f.get(target);
        List<Object> next = new ArrayList<>(old == null ? Collections.emptyList() : old);
        next.addAll(more);
        f.set(target, next);
    }

    /** Replaces a map field by a copy with `more` added. */
    private static void put(Class<?> type, Object target, String name, Map<String, ?> more) throws Exception {
        Field f = fieldOf(type, name);
        Map<?, ?> old = (Map<?, ?>) f.get(target);
        Map<Object, Object> next = new HashMap<>(old == null ? Collections.emptyMap() : old);
        next.putAll(more);
        f.set(target, next);
    }

    private static String oneLine(Throwable t) {
        String m = t.getClass().getSimpleName() + (t.getMessage() == null ? "" : ": " + t.getMessage());
        return m.replace('\t', ' ').replace('\n', ' ').replace('\r', ' ');
    }
}
