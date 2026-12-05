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
import java.util.jar.Manifest;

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
    /**
     * Forge (1.20.1) rather than NeoForge: the same loader a few years earlier. Its classes are under
     * net.minecraftforge, Minecraft's own methods and fields go by their SRG names there, and some steps differ.
     */
    private static boolean forge;

    /** FML's package. */
    private static String fml() {
        return forge ? "net.minecraftforge.fml." : "net.neoforged.fml.";
    }

    /** The package of NeoForge's (Forge's) own classes. */
    private static String api() {
        return forge ? "net.minecraftforge." : "net.neoforged.neoforge.";
    }

    /** Calls the first of `names` that `target` has: Minecraft's name for a method, then its SRG name on Forge. */
    private static Object callAny(Object target, String[] names, Object... args) throws Exception {
        NoSuchMethodException last = null;
        for (String n : names) {
            try {
                return call(target, n, args);
            } catch (NoSuchMethodException e) {
                last = e;
            }
        }
        throw last;
    }

    /** The game's one client object. */
    private static Object client(ClassLoader cl) throws Exception {
        Class<?> type = cls(cl, "net.minecraft.client.Minecraft");
        try {
            return stat(type, "getInstance");
        } catch (NoSuchMethodException e) {
            return stat(type, "m_91087_");
        }
    }

    private Neo() {}

    /** The game's class loader (the render thread's), when this is a NeoForge or Forge game that has started; else null. */
    static ClassLoader game() {
        for (Thread t : Thread.getAllStackTraces().keySet()) {
            if (!"Render thread".equals(t.getName())) continue;
            ClassLoader cl = t.getContextClassLoader();
            if (cl == null) return null;
            try {
                Class.forName("net.neoforged.fml.ModList", false, cl);
                forge = false;
                return cl;
            } catch (Throwable e) {
                try {
                    Class.forName("net.minecraftforge.fml.ModList", false, cl);
                    // Forge before 1.17 has no module layers: another loader altogether.
                    Class.forName("cpw.mods.cl.ModuleClassLoader", false, cl.getClass().getClassLoader());
                    forge = true;
                    return cl;
                } catch (Throwable e2) {
                    return null;
                }
            }
        }
        return null;
    }

    static String handle(ClassLoader cl, String[] f) throws Exception {
        // Classes this thread loads are found through its context loader by older Forge's event bus (1.19 and before):
        // the game's, as on the game's own threads.
        Thread.currentThread().setContextClassLoader(cl);
        Object mc = client(cl);
        if (mc == null || stat(cls(cl, fml() + "ModList"), "get") == null) return "fail\tnot-ready";
        if (!"add".equals(f[1])) return "fail\tneeds-start\t" + (forge ? "Forge" : "NeoForge") + " mods can only be added while the game runs";
        return Agent.onGame(mc, () -> add(cl, mc, f[2]));
    }

    private static String add(ClassLoader cl, Object mc, String path) throws Exception {
        String key = Agent.norm(path);
        Object modList = stat(cls(cl, fml() + "ModList"), "get");
        List<Object> containers = new ArrayList<>();
        String name = Paths.get(path).getFileName().toString();
        try {
            Path copy = Agent.copyOf(Paths.get(path));
            Object modFile = forge ? forgeFile(modList, copy) : neoFile(cl, copy);
            if (modFile == null) return "fail\tneeds-start\tnot a mod for this loader";
            if (!"MOD".equals(String.valueOf(call(modFile, "getType")))) return "fail\tneeds-start\ta library, not a mod";
            if (!Boolean.TRUE.equals(call(modFile, "identifyMods"))) return "fail\tneeds-start\tits mods.toml can't be read";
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
                    boolean needed = forge ? Boolean.TRUE.equals(call(dep, "isMandatory")) : "REQUIRED".equals(String.valueOf(call(dep, "getType")));
                    if (needed && !Boolean.TRUE.equals(call(modList, "isLoaded", on))) {
                        return "fail\tneeds\t" + on;
                    }
                }
            }
            if (!((Collection<?>) call(modFile, "getCoreMods")).isEmpty()) return "fail\tneeds-start\tit has core mods";
            List<String> mixins = new ArrayList<>();
            List<Path> transformers = new ArrayList<>();
            if (forge) {
                // Forge reads these as it sets the game up: the manifest's MixinConfigs, and the one fixed file.
                String configs;
                try (java.util.jar.JarFile jar = new java.util.jar.JarFile(copy.toFile())) {
                    Manifest manifest = jar.getManifest();
                    configs = manifest == null ? null : manifest.getMainAttributes().getValue("MixinConfigs");
                }
                if (configs != null) for (String c : configs.split(",")) if (!c.trim().isEmpty()) mixins.add(c.trim());
                Path at = (Path) call(modFile, "findResource", (Object) new String[] {"META-INF", "accesstransformer.cfg"});
                if (at != null && Files.exists(at)) transformers.add(at);
            } else {
                for (Object m : (Collection<?>) call(modFile, "getMixinConfigs")) mixins.add((String) call(m, "config"));
                for (Object t : (Collection<?>) call(modFile, "getAccessTransformers")) transformers.add((Path) t);
            }
            // Changing Minecraft's own classes needs the JetBrains Runtime's redefinition: without it, nothing is touched.
            boolean changes = !mixins.isEmpty() || !transformers.isEmpty();
            if (changes && !Agent.enhanced()) return "fail\tneeds-jbr";
            List<String> replays = new ArrayList<>();
            if (!mixins.isEmpty()) {
                String bound = Agent.startupBoundFor(cl, copy, mixins, replays);
                if (bound != null) return "fail\tneeds-start\t" + bound;
            }

            call(modFile, "identifyLanguage");
            Object scan = call(modFile, "compileContent");
            call(modFile, "setScanResult", scan, null);

            ModuleLayer layer = join(cl, call(modFile, "getSecureJar"));
            if (changes) {
                String failed = change(cl, modFile, name, mixins, transformers);
                if (failed != null) return failed;
                Agent.replay(cl, replays);
            }
            for (Object info : infos) {
                // Forge's scan notes which language loader makes each mod; NeoForge's mod info knows its own.
                Object language = forge ? ((Map<?, ?>) call(scan, "getTargets")).get(call(info, "getModId")) : call(info, "getLoader");
                if (language == null) return "fail\tneeds-start\tno mod class found in it";
                containers.add(call(language, "loadMod", info, scan, layer));
            }
            enlist(cl, modList, modFile, infos, containers, scan);
            synchronized (ADDED) {
                ADDED.add(key);
            }

            // Forge locks its network channels once the game has loaded; a mod makes its channel as it's constructed.
            Field channels = forge ? fieldOf(cls(cl, api() + "network.NetworkRegistry"), "lock") : null;
            // And some client setup (a block's render layer) is only allowed while its client loader says it's loading.
            Field loading = null;
            if (forge) {
                try {
                    loading = fieldOf(cls(cl, api() + "client.loading.ClientModLoader"), "loading");
                } catch (ReflectiveOperationException old) {
                    // A Forge without that check.
                }
            }
            if (channels != null) channels.setBoolean(null, false);
            if (loading != null) loading.setBoolean(null, true);
            try {
                start(cl, mc, modList, containers);
            } finally {
                if (channels != null) channels.setBoolean(null, true);
                if (loading != null) loading.setBoolean(null, false);
            }
            System.out.println("[ResinCraft] live mods: " + name + " started on " + (forge ? "Forge" : "NeoForge"));
            // The crash guard: an error in one of its listeners turns the mod off instead of crashing the game.
            Set<Module> modules = new HashSet<>(layer.modules());
            List<Object> buses = buses(cl, containers);
            int guarded = Guard.guard(buses, modules, key);
            System.out.println("[ResinCraft] live mods: " + guarded + " listeners of " + name + " guarded");
            Jei.fromScan(cl, scan);
            boolean data = forge && World.hasData(copy);
            // The resources reload (now, or once for all the mods the launcher adds together).
            World.reloadResources(cl, reload -> {
                if (!(reload instanceof java.util.concurrent.CompletableFuture)) return;
                java.util.concurrent.CompletableFuture<?> done = (java.util.concurrent.CompletableFuture<?>) reload;
                // Listeners it adds while the resources load (and in the work its setup queued) are guarded once they're in.
                done.thenRun(() -> Guard.guard(buses, modules, key));
                // A world data reload restarts JEI on Forge; without one, JEI is restarted once the resources are in.
                if (forge && !data) done.thenRunAsync(Jei::restart, (java.util.concurrent.Executor) mc);
            });
            World.afterAdd(cl, copy);
            if (data) Jei.forget();
            return "ok";
        } catch (Throwable e) {
            System.err.println("[ResinCraft] live mods: " + name + " failed to start");
            Throwable t = e instanceof InvocationTargetException && e.getCause() != null ? e.getCause() : e;
            t.printStackTrace();
            return "fail\tstart\t" + oneLine(t);
        }
    }

    /** NeoForge's reader: the jar's contents, then its neoforge.mods.toml. */
    private static Object neoFile(ClassLoader cl, Path jar) throws Exception {
        Object contents = stat(cls(cl, "cpw.mods.jarhandling.JarContents"), "of", jar);
        Object attrs = get(cls(cl, "net.neoforged.neoforgespi.locating.ModFileDiscoveryAttributes"), null, "DEFAULT");
        return stat(cls(cl, "net.neoforged.fml.loading.moddiscovery.readers.JarModsDotTomlModFileReader"), "createModFile", contents, attrs);
    }

    /** Forge's reader: the mods folder's own locator (the one that found the mods at the start) makes the mod file. */
    private static Object forgeFile(Object modList, Path jar) throws Exception {
        for (Object info : (List<?>) call(modList, "getModFiles")) {
            // Its provider (its locator before Forge 1.19).
            Object provider = callAny(call(info, "getFile"), new String[] {"getProvider", "getLocator"});
            if (provider == null) continue;
            Object made;
            try {
                made = call(provider, "createMod", (Object) new Path[] {jar});
            } catch (NoSuchMethodException e) {
                continue;
            }
            // Before Forge 1.19 it's the file itself, if any.
            if (made instanceof java.util.Optional) {
                Object file = ((java.util.Optional<?>) made).orElse(null);
                if (file == null) throw new IllegalStateException("unreadable mod file");
                return file;
            }
            Object file = call(made, "file");
            if (file == null) {
                Object why = call(made, "ex");
                throw why instanceof Exception ? (Exception) why : new IllegalStateException("unreadable mod file");
            }
            return file;
        }
        throw new IllegalStateException("no mod locator to read it with");
    }

    /**
     * A module layer for one jar on top of the game's (or of the mod added before), its module given to the game's own
     * class loader. That loader keeps which package is which module's, the modules it reads classes from, and the
     * configuration it finds them in: the new module joins all three. Every module of the layers below is made to read
     * the new one (they were resolved before it existed), so Minecraft's code can call into the mod.
     */
    private static ModuleLayer join(ClassLoader cl, Object secureJar) throws Exception {
        ModuleLayer below = top != null ? top : (ModuleLayer) stat(cls(cl, fml() + "loading.FMLLoader"), "getGameLayer");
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
            Class<?> fml = cls(cl, fml() + "loading.FMLLoader");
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
        Class<?> packLoader = cls(cl, api() + "resource.ResourcePackLoader");
        @SuppressWarnings("unchecked")
        Map<Object, Object> packs = (Map<Object, Object>) get(packLoader, null, "modResourcePacks");
        if (packs != null) {
            Object pack = stat(packLoader, "createPackForMod", fileInfo);
            packs.put(modFile, pack);
            // Forge makes that map anew for each world's data packs: the client's pack finder still holds the first one.
            for (Map<Object, Object> held : finderMaps(cl, packs)) held.put(modFile, pack);
        }

        Object loading = stat(cls(cl, fml() + "loading.FMLLoader"), "getLoadingModList");
        if (loading != null) {
            append(loading.getClass(), loading, "modFiles", Collections.singletonList(fileInfo));
            append(loading.getClass(), loading, "sortedList", infos);
            put(loading.getClass(), loading, "fileById", fileById);
        }
    }

    /**
     * The mod pack maps the client's pack finders hold, other than `current`: a finder is a lambda that keeps the map it
     * was made with.
     */
    @SuppressWarnings("unchecked")
    private static List<Map<Object, Object>> finderMaps(ClassLoader cl, Map<Object, Object> current) {
        List<Map<Object, Object>> found = new ArrayList<>();
        try {
            Object repo = World.callAny(World.client(cl), new String[] {"getResourcePackRepository", "m_91099_"});
            for (Class<?> c = repo.getClass(); c != null; c = c.getSuperclass()) {
                for (java.lang.reflect.Field f : c.getDeclaredFields()) {
                    if (java.lang.reflect.Modifier.isStatic(f.getModifiers()) || !java.util.Collection.class.isAssignableFrom(f.getType())) continue;
                    f.setAccessible(true);
                    Object sources = f.get(repo);
                    if (sources == null) continue;
                    for (Object source : new ArrayList<>((java.util.Collection<?>) sources)) {
                        if (source == null) continue;
                        for (java.lang.reflect.Field g : source.getClass().getDeclaredFields()) {
                            if (java.lang.reflect.Modifier.isStatic(g.getModifiers()) || !Map.class.isAssignableFrom(g.getType())) continue;
                            g.setAccessible(true);
                            Object m = g.get(source);
                            if (m == null || m == current || found.contains(m) || !sameKind((Map<?, ?>) m, current)) continue;
                            found.add((Map<Object, Object>) m);
                        }
                    }
                }
            }
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: client mod packs not found (" + e + ")");
        }
        return found;
    }

    /** Whether `m` maps the same kind of keys to the same kind of values as `current` (mod files to their packs). */
    private static boolean sameKind(Map<?, ?> m, Map<?, ?> current) {
        if (m.isEmpty() || current.isEmpty()) return false;
        Map.Entry<?, ?> a = m.entrySet().iterator().next(), b = current.entrySet().iterator().next();
        return a.getKey() != null && b.getKey() != null && a.getKey().getClass() == b.getKey().getClass()
                && a.getValue() != null && b.getValue() != null && a.getValue().getClass().getSuperclass() == b.getValue().getClass().getSuperclass();
    }

    /** What the loader sends every mod while the game starts, sent to these containers alone, in its order. */
    private static void start(ClassLoader cl, Object mc, Object modList, List<Object> containers) throws Exception {
        String life = fml() + "event.lifecycle.";
        Object context = stat(cls(cl, fml() + "ModLoadingContext"), "get");
        // The registries are open from before the mods are made until the registry events are over, as at a start: a
        // mod may make its blocks as its class loads (AE2 on Forge), and a block wants its place in the registry.
        Class<?> gameData = cls(cl, api() + "registries.GameData");
        stat(gameData, "unfreezeData");
        // NeoForge refuses a registry of the mod's own once the start's new-registry event is over; it tells by this set.
        Field pending = forge ? null : fieldOf(cls(cl, api() + "registries.RegistryManager"), "pendingModdedRegistries");
        if (pending != null && pending.get(null) == null) pending.set(null, new HashSet<>());
        try {
            construct(cl, context, containers);
            dispatch(cl, containers, "FMLConstructModEvent", "CONSTRUCT");
            register(cl, context, modList, gameData, containers);
        } finally {
            if (pending != null) pending.set(null, null);
            stat(gameData, "freezeData");
        }
        if (!forge) for (Object c : containers) accept(context, c, make(cls(cl, api() + "event.BlockEntityTypeAddBlocksEvent")));
        if (!forge) payloads(cl, mc, context, containers);
        finish(cl, mc, context, containers);
    }

    /**
     * NeoForge's network messages: at a start every mod registers its own (RegisterPayloadHandlersEvent) and the
     * registry is locked; a connection then agrees on the channels both sides have, once, as it joins. The new mod
     * registers its messages the same way (the lock opened for it), and every open connection of this game, the
     * client's and the world server's side of it, gets the new channels added to what it agreed on. Without that,
     * the mod's first message to its own world ("may not be sent to the server") stops the game.
     */
    private static void payloads(ClassLoader cl, Object mc, Object context, List<Object> containers) throws Exception {
        String net = api() + "network.registration.";
        Class<?> registry = cls(cl, net + "NetworkRegistry");
        Field lock = fieldOf(registry, "setup");
        Map<?, ?> all = (Map<?, ?>) fieldOf(registry, "PAYLOAD_REGISTRATIONS").get(null);
        Map<Object, Set<Object>> before = new HashMap<>();
        for (Map.Entry<?, ?> e : all.entrySet()) before.put(e.getKey(), new HashSet<>(((Map<?, ?>) e.getValue()).keySet()));
        lock.setBoolean(null, false);
        try {
            Object event = make(cls(cl, api() + "network.event.RegisterPayloadHandlersEvent"));
            for (Object c : containers) accept(context, c, event);
        } finally {
            lock.setBoolean(null, true);
        }
        // protocol → the new channels (id → version).
        Map<Object, Map<Object, String>> added = new HashMap<>();
        for (Map.Entry<?, ?> e : all.entrySet()) {
            for (Map.Entry<?, ?> r : ((Map<?, ?>) e.getValue()).entrySet()) {
                if (before.get(e.getKey()).contains(r.getKey())) continue;
                added.computeIfAbsent(e.getKey(), k -> new HashMap<>()).put(r.getKey(), (String) call(r.getValue(), "version"));
            }
        }
        if (added.isEmpty()) return;
        List<Object> connections = new ArrayList<>();
        Object listener = call(mc, "getConnection");
        if (listener != null) connections.add(call(listener, "getConnection"));
        Object server = call(mc, "getSingleplayerServer");
        if (server != null) {
            Object serverSide = call(server, "getConnection");
            if (serverSide != null) synchronized (serverSide) {
                connections.addAll((Collection<?>) call(serverSide, "getConnections"));
            }
        }
        Class<?> attributes = cls(cl, net + "ChannelAttributes");
        Class<?> setupType = cls(cl, net + "NetworkPayloadSetup");
        Class<?> channelType = cls(cl, net + "NetworkChannel");
        int opened = 0;
        for (Object connection : connections) {
            Object setup = stat(attributes, "getPayloadSetup", connection);
            // A connection that never agreed on channels (not NeoForge on both sides) is left as it is.
            if (setup == null) continue;
            Map<Object, Map<Object, Object>> channels = new HashMap<>();
            for (Map.Entry<?, ?> e : ((Map<?, ?>) call(setup, "channels")).entrySet()) channels.put(e.getKey(), new HashMap<>((Map<?, ?>) e.getValue()));
            for (Map.Entry<Object, Map<Object, String>> e : added.entrySet()) {
                Map<Object, Object> mine = channels.computeIfAbsent(e.getKey(), k -> new HashMap<>());
                for (Map.Entry<Object, String> ch : e.getValue().entrySet()) mine.put(ch.getKey(), make(channelType, ch.getKey(), ch.getValue()));
            }
            stat(attributes, "setPayloadSetup", connection, make(setupType, channels));
            opened++;
        }
        int count = 0;
        for (Map<Object, String> m : added.values()) count += m.size();
        System.out.println("[ResinCraft] live mods: " + count + " network channels added (" + opened + " open connections)");
    }

    private static void construct(ClassLoader cl, Object context, List<Object> containers) throws Exception {
        for (Object c : containers) {
            call(context, "setActiveContainer", c);
            try {
                if (forge) {
                    // Each kind of container keeps what it does at a stage; construction is the first.
                    Object stage = get(cls(cl, fml() + "ModLoadingStage"), null, "CONSTRUCT");
                    Object work = ((Map<?, ?>) get(c.getClass(), c, "activityMap")).get(stage);
                    if (work != null) ((Runnable) work).run();
                } else {
                    call(c, "constructMod");
                }
            } finally {
                call(context, "setActiveContainer", (Object) null);
            }
        }
    }

    private static void register(ClassLoader cl, Object context, Object modList, Class<?> gameData, List<Object> containers) throws Exception {
        // Registries of the mod's own (AE2's kinds of storage) are asked for first, then made.
        Object fresh = make(cls(cl, api() + "registries.NewRegistryEvent"));
        for (Object c : containers) accept(context, c, fresh);
        call(fresh, "fill");
        if (!forge) fieldOf(cls(cl, api() + "registries.RegistryManager"), "pendingModdedRegistries").set(null, null);
        if (forge) {
            // Forge's own registration (it opens each registry, sends its event and locks it, fills object holders
            // and sorts the creative tabs), with the mod list holding these mods alone while it runs.
            Field sorted = fieldOf(modList.getClass(), "sortedContainers");
            Object all = sorted.get(modList);
            try {
                sorted.set(modList, new ArrayList<>(containers));
                // At a start no Forge registry is locked until its own event is over, and a mod may fill several in
                // one event (AE2 adds its items with its blocks).
                Object active = get(cls(cl, api() + "registries.RegistryManager"), null, "ACTIVE");
                for (Object r : new ArrayList<>(((Map<?, ?>) get(active.getClass(), active, "registries")).values())) call(r, "unfreeze");
                stat(gameData, "postRegisterEvents");
            } finally {
                sorted.set(modList, all);
            }
        } else {
            // Each registry's event, in NeoForge's order.
            Object root = get(cls(cl, "net.minecraft.core.registries.BuiltInRegistries"), null, "REGISTRY");
            Class<?> keyType = cls(cl, "net.minecraft.resources.ResourceKey");
            Class<?> registerEvent = cls(cl, api() + "registries.RegisterEvent");
            for (Object name : (Collection<?>) stat(gameData, "getRegistrationOrder")) {
                Object registry = call(root, "get", name);
                if (registry == null) continue;
                Object event = make(registerEvent, stat(keyType, "createRegistryKey", name), registry);
                for (Object c : containers) accept(context, c, event);
            }
        }
    }

    private static void finish(ClassLoader cl, Object mc, Object context, List<Object> containers) throws Exception {
        // Its client and common configs (startup ones load as they're registered, server ones with a world).
        Class<?> tracker = cls(cl, fml() + "config.ConfigTracker");
        Object track = get(tracker, null, "INSTANCE");
        Object byMod = get(tracker, track, "configsByMod");
        Object configDir = call(get(cls(cl, fml() + "loading.FMLPaths"), null, "CONFIGDIR"), "get");
        for (Object c : containers) {
            Object mine = ((Map<?, ?>) byMod).get(call(c, "getModId"));
            if (mine == null) continue;
            Collection<?> list = mine instanceof Map ? ((Map<?, ?>) mine).values() : (Collection<?>) mine;
            for (Object config : new ArrayList<>(list)) {
                String type = String.valueOf(call(config, "getType"));
                if (!type.equals("CLIENT") && !type.equals("COMMON")) continue;
                if (forge) call(track, "openConfig", config, configDir);
                else stat(tracker, "openConfig", config, configDir, null);
            }
        }

        dispatch(cl, containers, "FMLCommonSetupEvent", "COMMON_SETUP");
        dispatch(cl, containers, "FMLClientSetupEvent", "SIDED_SETUP");

        // The client's registration events that only add to what's there.
        // Each is made from the client's own objects it takes (its particle engine, colour tables, options, resources);
        // a loader version without one, or that makes it of something else, skips it. The names changed over the
        // years: both are tried.
        String client = api() + "client.event.";
        List<Object> events = new ArrayList<>();
        for (String name : CLIENT_EVENTS) {
            Object e = fromClient(cl, mc, client + name);
            if (e != null) events.add(e);
        }
        for (Object c : containers) {
            for (Object e : events) accept(context, c, e);
        }
        // The client's tables that are filled once as the game starts (tooltips, menu screens and others): this mod's
        // entries are added to them. Without its tooltip factories, hovering one of its items stops the game.
        for (String[] table : CLIENT_TABLES) addToTable(cl, context, containers, table);
        hudLayers(cl, mc, context, containers);
        itemDecorations(cl, context, containers);
        // NeoForge 21's item and block extensions, which its event puts straight into NeoForge's own tables.
        try {
            Class<?> ext = cls(cl, api() + "client.extensions.common.RegisterClientExtensionsEvent");
            Object e = reach(ext.getDeclaredConstructor(), ext).newInstance();
            for (Object c : containers) accept(context, c, e);
        } catch (ClassNotFoundException | NoSuchMethodException absent) {
            // An older loader: items make their own as they're made.
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: client extensions not added (" + e + ")");
        }

        dispatch(cl, containers, "InterModEnqueueEvent", "ENQUEUE_IMC");
        dispatch(cl, containers, "InterModProcessEvent", "PROCESS_IMC");
        dispatch(cl, containers, "FMLLoadCompleteEvent", "COMPLETE");
        if (forge) {
            Object done = get(cls(cl, fml() + "ModLoadingStage"), null, "DONE");
            for (Object c : containers) fieldOf(c.getClass(), "modLoadingStage").set(c, done);
        }
    }

    /**
     * The client registration events a mod sends nothing back from but what it adds to the client's objects, in the
     * order the game sends them as it starts. The resource reload after the mod starts uses what they add.
     */
    private static final String[] CLIENT_EVENTS = {
        "RegisterKeyMappingsEvent",
        "RegisterParticleProvidersEvent", "ParticleFactoryRegisterEvent",
        "RegisterColorHandlersEvent$Block", "ColorHandlerEvent$Block",
        "RegisterColorHandlersEvent$Item", "ColorHandlerEvent$Item",
        "RegisterClientReloadListenersEvent",
        "EntityRenderersEvent$RegisterLayerDefinitions",
        "EntityRenderersEvent$RegisterRenderers",
    };

    /**
     * The client's tables filled once at a start, by an event given an empty map: {event, the class holding the table,
     * its static field}. A class not under net.minecraft is the loader's own. A loader without the event skips it.
     */
    private static final String[][] CLIENT_TABLES = {
        {"client.event.RegisterClientTooltipComponentFactoriesEvent", "client.gui.ClientTooltipComponentManager", "FACTORIES"},
        {"client.event.RegisterMenuScreensEvent", "net.minecraft.client.gui.screens.MenuScreens", "SCREENS"},
        {"client.event.RegisterNamedRenderTypesEvent", "client.NamedRenderTypeManager", "RENDER_TYPES"},
        {"client.event.RegisterDimensionSpecialEffectsEvent", "client.DimensionSpecialEffectsManager", "EFFECTS"},
        {"client.event.RegisterEntitySpectatorShadersEvent", "client.EntitySpectatorShaderManager", "SHADERS"},
    };

    /**
     * The mod's HUD layers. NeoForge 21: the event adds to the HUD's own list of layers, which it draws from each frame.
     * Forge: its overlays are a list made once from the event's map and order, made again with the mod's.
     */
    @SuppressWarnings("unchecked")
    private static void hudLayers(ClassLoader cl, Object mc, Object context, List<Object> containers) {
        try {
            if (!forge) {
                Class<?> managerType;
                try {
                    managerType = cls(cl, api() + "client.gui.GuiLayerManager");
                } catch (ClassNotFoundException older) {
                    return;
                }
                Object gui = clientPart(mc, cls(cl, "net.minecraft.client.gui.Gui"));
                Object manager = null;
                for (Field f : gui.getClass().getDeclaredFields()) {
                    if (managerType.isAssignableFrom(f.getType()) && !Modifier.isStatic(f.getModifiers())) manager = reach(f, gui.getClass()).get(gui);
                }
                if (manager == null) return;
                List<Object> layers = (List<Object>) get(managerType, manager, "layers");
                int before = layers.size();
                Class<?> event = cls(cl, api() + "client.event.RegisterGuiLayersEvent");
                Object e = reach(event.getConstructor(List.class), event).newInstance(layers);
                for (Object c : containers) accept(context, c, e);
                if (layers.size() != before) System.out.println("[ResinCraft] live mods: " + (layers.size() - before) + " HUD layers added");
                return;
            }
            Class<?> manager;
            try {
                manager = cls(cl, api() + "client.gui.overlay.GuiOverlayManager");
            } catch (ClassNotFoundException older) {
                return;
            }
            Class<?> named = cls(cl, api() + "client.gui.overlay.NamedGuiOverlay");
            List<?> current = (List<?>) get(manager, null, "OVERLAYS");
            Map<Object, Object> overlays = new HashMap<>();
            List<Object> order = new ArrayList<>();
            for (Object o : current) {
                Object id = call(o, "id");
                overlays.put(id, call(o, "overlay"));
                order.add(id);
            }
            int before = order.size();
            Class<?> event = cls(cl, api() + "client.event.RegisterGuiOverlaysEvent");
            Object e = reach(event.getConstructor(Map.class, List.class), event).newInstance(overlays, order);
            for (Object c : containers) accept(context, c, e);
            if (order.size() == before) return;
            Constructor<?> make = reach(named.getConstructors()[0], named);
            List<Object> all = new ArrayList<>();
            Map<Object, Object> byName = new LinkedHashMap<>();
            for (Object id : order) {
                Object o = make.newInstance(id, overlays.get(id));
                all.add(o);
                byName.put(id, o);
            }
            Field list = fieldOf(manager, "OVERLAYS");
            list.set(null, list.getType().getMethod("copyOf", Collection.class).invoke(null, all));
            Field names = fieldOf(manager, "OVERLAYS_BY_NAME");
            names.set(null, names.getType().getMethod("copyOf", Map.class).invoke(null, byName));
            System.out.println("[ResinCraft] live mods: " + (order.size() - before) + " HUD overlays added");
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: HUD layers not added (" + e + ")");
        }
    }

    /** The mod's item decorations (drawn over items in slots): added to the decorations each item already has. */
    @SuppressWarnings("unchecked")
    private static void itemDecorations(ClassLoader cl, Object context, List<Object> containers) {
        try {
            Class<?> handler;
            try {
                handler = cls(cl, api() + "client.ItemDecoratorHandler");
            } catch (ClassNotFoundException older) {
                return;
            }
            Class<?> event = cls(cl, api() + "client.event.RegisterItemDecorationsEvent");
            Map<Object, List<Object>> added = new LinkedHashMap<>();
            Object e = reach(event.getConstructor(Map.class), event).newInstance(added);
            for (Object c : containers) accept(context, c, e);
            if (added.isEmpty()) return;
            Field lookup = fieldOf(handler, "DECORATOR_LOOKUP");
            Map<Object, Object> both = new HashMap<>((Map<Object, Object>) lookup.get(null));
            Constructor<?> make = reach(handler.getDeclaredConstructor(List.class), handler);
            for (Map.Entry<Object, List<Object>> en : added.entrySet()) {
                List<Object> list = new ArrayList<>();
                Object had = both.get(en.getKey());
                if (had != null) list.addAll((List<Object>) get(handler, had, "itemDecorators"));
                list.addAll(en.getValue());
                both.put(en.getKey(), make.newInstance(list));
            }
            lookup.set(null, both);
            System.out.println("[ResinCraft] live mods: decorations added for " + added.size() + " items");
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: item decorations not added (" + e + ")");
        }
    }

    /** Sends one of CLIENT_TABLES' events to these containers and adds what they put in to the client's table. */
    @SuppressWarnings("unchecked")
    private static void addToTable(ClassLoader cl, Object context, List<Object> containers, String[] table) {
        String name = table[0].substring(table[0].lastIndexOf('.') + 1);
        try {
            Class<?> type;
            try {
                type = cls(cl, api() + table[0]);
            } catch (ClassNotFoundException absent) {
                return;
            }
            Constructor<?> make = null;
            for (Constructor<?> k : type.getDeclaredConstructors()) {
                if (k.getParameterCount() == 1 && k.getParameterTypes()[0] == Map.class) make = k;
            }
            if (make == null) return;
            Class<?> holder = cls(cl, table[1].startsWith("net.minecraft.") ? table[1] : api() + table[1]);
            Field field = reach(holder.getDeclaredField(table[2]), holder);
            Map<Object, Object> added = new LinkedHashMap<>();
            Object event = reach(make, type).newInstance(added);
            for (Object c : containers) accept(context, c, event);
            if (added.isEmpty()) return;
            Map<Object, Object> held = (Map<Object, Object>) field.get(null);
            try {
                held.putAll(added);
            } catch (UnsupportedOperationException fixed) {
                // An unchangeable copy (Guava's): replaced by one with this mod's entries too.
                Map<Object, Object> both = new LinkedHashMap<>(held);
                both.putAll(added);
                Object value = field.getType().isInstance(both) ? both : field.getType().getMethod("copyOf", Map.class).invoke(null, both);
                field.set(null, value);
            }
            System.out.println("[ResinCraft] live mods: " + added.size() + " added by " + name);
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: " + name + " not sent (" + e + ")");
        }
    }

    /** An event made of the client's own objects by type, or null when this loader has no such event or can't fill it. */
    private static Object fromClient(ClassLoader cl, Object mc, String name) {
        Class<?> type;
        try {
            type = cls(cl, name);
        } catch (ClassNotFoundException missing) {
            return null;
        }
        // The fullest first: Forge's event bus gives every event an empty constructor too, which leaves its fields unset.
        Constructor<?>[] all = type.getDeclaredConstructors();
        java.util.Arrays.sort(all, (x, y) -> y.getParameterCount() - x.getParameterCount());
        for (Constructor<?> k : all) {
            Class<?>[] params = k.getParameterTypes();
            Object[] args = new Object[params.length];
            boolean filled = true;
            for (int i = 0; i < params.length && filled; i++) {
                args[i] = clientPart(mc, params[i]);
                filled = args[i] != null;
            }
            if (!filled) continue;
            try {
                return reach(k, type).newInstance(args);
            } catch (Throwable e) {
                System.out.println("[ResinCraft] live mods: couldn't make " + name + ": " + e);
            }
        }
        System.out.println("[ResinCraft] live mods: skipped " + name);
        return null;
    }

    /** The client's object of this type (a field of the client), or null. Plain types (a map, a list) aren't guessed. */
    private static Object clientPart(Object mc, Class<?> want) {
        if (!want.getName().startsWith("net.minecraft.")) return null;
        for (Class<?> c = mc.getClass(); c != null; c = c.getSuperclass()) {
            for (Field f : c.getDeclaredFields()) {
                if (java.lang.reflect.Modifier.isStatic(f.getModifiers()) || !want.isAssignableFrom(f.getType())) continue;
                try {
                    Object v = reach(f, c).get(mc);
                    if (v != null) return v;
                } catch (Throwable ignored) {
                }
            }
        }
        return null;
    }

    /** The game's event bus and these containers' own buses. */
    private static List<Object> buses(ClassLoader cl, List<Object> containers) {
        List<Object> buses = new ArrayList<>();
        try {
            buses.add(get(cls(cl, api() + (forge ? "common.MinecraftForge" : "common.NeoForge")), null, "EVENT_BUS"));
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: the game's event bus not found (" + e + ")");
        }
        for (Object c : containers) {
            try {
                Object bus = call(c, "getEventBus");
                if (bus != null) buses.add(bus);
            } catch (Throwable none) {
                // A container without a bus of its own.
            }
        }
        return buses;
    }

    /** One event to one container, which is the active one meanwhile (Forge mods ask the loading context for their bus). */
    private static void accept(Object context, Object container, Object event) throws Exception {
        call(context, "setActiveContainer", container);
        try {
            call(container, "acceptEvent", event);
        } finally {
            call(context, "setActiveContainer", (Object) null);
        }
    }

    /**
     * One of the lifecycle events: sent, then the work it queued is run. NeoForge makes the event of the container and
     * a work queue; Forge of the container and the loading stage, whose queue it keeps itself.
     */
    private static void dispatch(ClassLoader cl, List<Object> containers, String event, String stage) throws Exception {
        Class<?> type = cls(cl, fml() + "event.lifecycle." + event);
        Class<?> queueType = cls(cl, fml() + "DeferredWorkQueue");
        Object context = stat(cls(cl, fml() + "ModLoadingContext"), "get");
        Object queue;
        if (forge) {
            Object at = get(cls(cl, fml() + "ModLoadingStage"), null, stage);
            for (Object c : containers) {
                fieldOf(c.getClass(), "modLoadingStage").set(c, at);
                accept(context, c, make(type, c, at));
            }
            queue = ((java.util.Optional<?>) stat(queueType, "lookup", java.util.Optional.of(at))).orElse(null);
        } else {
            queue = make(queueType, event);
            for (Object c : containers) accept(context, c, make(type, c, queue));
        }
        if (queue != null) call(queue, "runTasks");
    }

    // ---------- Reaching into the game ----------

    static Class<?> cls(ClassLoader cl, String name) throws ClassNotFoundException {
        return Class.forName(name, true, cl);
    }

    /** Makes `o` reachable; a module that isn't open (ModLauncher's) is opened to the agent first. */
    static <T extends AccessibleObject> T reach(T o, Class<?> owner) {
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
