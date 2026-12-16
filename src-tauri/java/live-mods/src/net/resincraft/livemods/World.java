package net.resincraft.livemods;

import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.nio.file.Path;
import java.util.Enumeration;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * The open world, for a mod added live while one is open (the game's own server: singleplayer or a LAN world). A mod's
 * recipes, tags, loot tables and advancements are game data, which the server only reads when the world opens or on
 * /reload: after a mod with data is added, the server reloads its data the way /reload does (new data packs, the mod's
 * among them, are switched on). The server then sends recipes and tags to the player again, and mods that list them
 * (JEI) rebuild from that.
 *
 * Minecraft's names differ by game: its own from 26.1 and on NeoForge, Fabric's intermediary names before 26.1, the
 * SRG names on Forge. Each method is tried by all of them.
 */
final class World {
    private World() {}

    private static final String[] INSTANCE = {"getInstance", "method_1551", "m_91087_"};
    private static final String[] SERVER = {"getSingleplayerServer", "method_1576", "m_91092_"};
    private static final String[] COMMANDS = {"getCommands", "method_3734", "m_129892_"};
    private static final String[] SOURCE = {"createCommandSourceStack", "method_3739", "m_129893_"};
    private static final String[] PERFORM = {"performPrefixedCommand", "method_44252", "m_230957_"};

    /** The game's client object, through the game's class loader. */
    static Object client(ClassLoader cl) throws Exception {
        Class<?> type;
        try {
            type = Class.forName("net.minecraft.client.Minecraft", true, cl);
        } catch (ClassNotFoundException e) {
            type = Class.forName("net.minecraft.class_310", true, cl);
        }
        return invoke(null, type, INSTANCE);
    }

    /** The open world's server, or null when no world of this game's own is open (the title screen, or a server). */
    static Object server(Object client) throws Exception {
        return invoke(client, client.getClass(), SERVER);
    }

    /** Whether the jar at `jar` is a recipe viewer: JEI, REI or EMI. */
    static boolean viewer(Path jar) {
        try (ZipFile z = new ZipFile(jar.toFile())) {
            for (Enumeration<? extends ZipEntry> e = z.entries(); e.hasMoreElements(); ) {
                String n = e.nextElement().getName();
                if (n.startsWith("mezz/jei/") || n.startsWith("me/shedaniel/rei/") || n.startsWith("dev/emi/emi/")) return true;
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    /** Whether the jar at `jar` has game data (a data folder). */
    static boolean hasData(Path jar) {
        try (ZipFile z = new ZipFile(jar.toFile())) {
            for (Enumeration<? extends ZipEntry> e = z.entries(); e.hasMoreElements(); ) {
                if (e.nextElement().getName().startsWith("data/")) return true;
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    /**
     * After a mod was added: with a world open and the mod bringing data, the world's data reloads as /reload does. So it
     * does for a recipe viewer (JEI, REI, EMI): it lists what the server sends as the player joins, sent again then.
     */
    static void afterAdd(ClassLoader cl, Path jar) {
        if (!hasData(jar) && !viewer(jar)) return;
        synchronized (World.class) {
            if (holding) {
                heldData = true;
                return;
            }
        }
        reloadData(cl);
    }

    private static void reloadData(ClassLoader cl) {
        try {
            Object server = server(client(cl));
            if (server == null) return;
            System.out.println("[ResinCraft] live mods: world data reloading");
            java.util.concurrent.CompletableFuture<Void> done = new java.util.concurrent.CompletableFuture<>();
            reloading = done;
            run(server, "reload", done);
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: world data not reloaded (" + e + ")");
        }
    }

    /**
     * Runs a command on the open world's server, as its console does (on the server's thread; what it says goes to the
     * log). For the launcher's own checks: only while RESIN_LIVEMODS_TEST is set in the game's environment.
     */
    static String command(ClassLoader cl, String text) throws Exception {
        if (System.getenv("RESIN_LIVEMODS_TEST") == null) return "fail\tbad-request";
        if (text.startsWith("jei-dump ")) return Jei.dump(cl, text.substring("jei-dump ".length()));
        if (text.startsWith("res ")) return resources(cl, text.substring(4).trim().split(" "));
        if (text.startsWith("mixed ")) {
            // "mixed <class> <part of a method name>": the class's methods with that in their name (a mixin's handlers).
            String[] a = text.substring(6).trim().split(" ");
            java.util.List<String> found = new java.util.ArrayList<>();
            for (Method m : Class.forName(a[0], false, cl).getDeclaredMethods()) if (m.getName().contains(a[1])) found.add(m.getName());
            return "ok	" + found;
        }
        if (text.startsWith("itemmodel ")) return itemModel(cl, text.substring(10).trim());
        Object server = server(client(cl));
        if (server == null) return "fail\tno-world";
        run(server, text);
        return "ok";
    }

    /**
     * A streamer's TikTok action: one command on the open world's server, as its console runs it (on the server's
     * thread). The launcher only sends commands the streamer's allow-list lets through; this side refuses anything with
     * a line break, so one request is one command. "fail\tno-world" on the title screen or on someone else's server.
     */
    static String stream(ClassLoader cl, String text) throws Exception {
        if (text.isEmpty() || text.length() > 2000 || text.indexOf('\n') >= 0 || text.indexOf('\r') >= 0) return "fail\tbad-request";
        Object server = server(client(cl));
        if (server == null) return "fail\tno-world";
        run(server, text.startsWith("/") ? text.substring(1) : text);
        return "ok";
    }

    private static final String[] RESOURCE_MANAGER = {"getResourceManager", "method_1478", "m_91098_"};
    private static final String[] LIST = {"listResources", "method_14488", "m_214159_"};
    private static final String[] GET = {"getResource", "method_14486", "m_213713_"};
    private static final String[] PACKS = {"listPacks", "method_29213", "m_7536_"};
    private static final String[] PACK_ID = {"packId", "method_14409", "m_5542_"};

    /**
     * For the launcher's checks: what the client's resource manager has of a namespace. Asked "res ae2 models/item
     * ae2:models/item/controller.json", says how many files it lists under that folder, whether it opens that file, and
     * its packs.
     */
    static String resources(ClassLoader cl, String[] a) throws Exception {
        Object manager = callAny(client(cl), RESOURCE_MANAGER);
        String ns = a[0];
        java.util.function.Predicate<Object> mine = rl -> rl.toString().startsWith(ns + ":");
        java.util.Map<?, ?> listed = (java.util.Map<?, ?>) invoke(manager, manager.getClass(), LIST, a[1], mine);
        Class<?> rl;
        try {
            rl = Class.forName("net.minecraft.resources.ResourceLocation", true, cl);
        } catch (ClassNotFoundException fabric) {
            rl = Class.forName("net.minecraft.class_2960", true, cl);
        }
        Object id;
        try {
            java.lang.reflect.Constructor<?> make = rl.getDeclaredConstructor(String.class);
            make.setAccessible(true);
            id = make.newInstance(a[2]);
        } catch (NoSuchMethodException newer) {
            id = invoke(null, rl, new String[] {"parse", "method_60654"}, a[2]);
        }
        Object got = invoke(manager, manager.getClass(), GET, id);
        boolean found = got instanceof java.util.Optional ? ((java.util.Optional<?>) got).isPresent() : got != null;
        java.util.List<String> packs = new java.util.ArrayList<>();
        Object all = callAny(manager, PACKS);
        java.util.Iterator<?> it = all instanceof java.util.stream.Stream ? ((java.util.stream.Stream<?>) all).iterator() : ((Iterable<?>) all).iterator();
        while (it.hasNext()) {
            Object pack = it.next();
            String name = String.valueOf(callAny(pack, PACK_ID));
            // Forge's and NeoForge's one pack of all mods: the mods' packs it holds.
            try {
                java.lang.reflect.Field d = pack.getClass().getDeclaredField("delegates");
                d.setAccessible(true);
                java.util.List<String> inner = new java.util.ArrayList<>();
                for (Object x : (java.util.List<?>) d.get(pack)) inner.add(String.valueOf(callAny(x, PACK_ID)));
                name += inner;
            } catch (NoSuchFieldException plain) {
                // Not one.
            }
            packs.add(name);
        }
        for (String loader : new String[] {"net.minecraftforge.resource.ResourcePackLoader", "net.neoforged.neoforge.resource.ResourcePackLoader"}) {
            try {
                java.lang.reflect.Field f = Class.forName(loader, true, cl).getDeclaredField("modResourcePacks");
                f.setAccessible(true);
                java.util.Map<?, ?> m = (java.util.Map<?, ?>) f.get(null);
                java.util.List<String> ids = new java.util.ArrayList<>();
                for (Object v : m.values()) ids.add(String.valueOf(callAny(v, PACK_ID)));
                packs.add("loader:" + ids);
            } catch (Throwable absent) {
                // The other loader.
            }
        }
        return "ok\tlisted=" + listed.size() + " found=" + found + " packs=" + packs;
    }

    /** For the launcher's checks: the kind of model the game draws the item `id` ("ae2:facade") with. */
    static String itemModel(ClassLoader cl, String id) throws Exception {
        Class<?> rl;
        try {
            rl = Class.forName("net.minecraft.resources.ResourceLocation", true, cl);
        } catch (ClassNotFoundException fabric) {
            rl = Class.forName("net.minecraft.class_2960", true, cl);
        }
        Object key;
        try {
            java.lang.reflect.Constructor<?> make = rl.getDeclaredConstructor(String.class);
            make.setAccessible(true);
            key = make.newInstance(id);
        } catch (NoSuchMethodException newer) {
            key = invoke(null, rl, new String[] {"parse", "method_60654"}, id);
        }
        Object items = items(cl);
        Object item = typed(items, new String[] {"get", "getValue", "method_10223", "m_7745_"}, key);
        Object model = typed(callAny(callAny(client(cl), ITEM_RENDERER), SHAPER), ITEM_MODEL, item);
        return "ok\titem=" + item + " model=" + (model == null ? "none" : model.getClass().getName());
    }

    /** Calls the first method of `names` on `target` that takes these arguments' types; NoSuchMethodException if none. */
    private static Object typed(Object target, String[] names, Object... args) throws Exception {
        for (String n : names) {
            for (Class<?> c = target.getClass(); c != null; c = c.getSuperclass()) {
                for (Method m : c.getDeclaredMethods()) {
                    if (!m.getName().equals(n) || m.getParameterCount() != args.length || Modifier.isStatic(m.getModifiers())) continue;
                    boolean fits = true;
                    for (int i = 0; i < args.length; i++) fits &= m.getParameterTypes()[i].isInstance(args[i]);
                    if (!fits) continue;
                    m.setAccessible(true);
                    try {
                        return m.invoke(target, args);
                    } catch (java.lang.reflect.InvocationTargetException e) {
                        throw e.getCause() instanceof Exception ? (Exception) e.getCause() : e;
                    }
                }
            }
        }
        throw new NoSuchMethodException(target.getClass().getName() + "." + names[0]);
    }

    private static final String[] ITEM_RENDERER = {"getItemRenderer", "method_1480", "m_91291_"};
    private static final String[] SHAPER = {"getItemModelShaper", "method_4012", "m_115103_"};
    private static final String[] ITEM_MODEL = {"getItemModel", "method_3304", "m_109394_"};
    private static final String[] REGISTER_MODEL = {"register", "method_3309", "m_109396_"};
    private static final String[] KEY = {"getKey", "method_10221", "m_7981_"};

    /** The game's item registry (BuiltInRegistries.ITEM). */
    private static Object items(ClassLoader cl) throws Exception {
        Class<?> registries;
        try {
            registries = Class.forName("net.minecraft.core.registries.BuiltInRegistries", true, cl);
        } catch (ClassNotFoundException fabric) {
            registries = Class.forName("net.minecraft.class_7923", true, cl);
        }
        for (String n : new String[] {"ITEM", "field_41178", "f_257033_"}) {
            try {
                return registries.getField(n).get(null);
            } catch (NoSuchFieldException other) {
                // The next name.
            }
        }
        throw new NoSuchFieldException("BuiltInRegistries.ITEM");
    }

    /**
     * The item renderer's table of models by item is filled once, as the game starts, from the items there are then:
     * an item a mod added later has none, and is drawn with the missing model (purple and black). Each item without
     * one gets its inventory model ("<id>#inventory"), which the resource reload that follows bakes. Games from 1.21.4
     * on find an item's model by its id, with no such table.
     */
    static void itemModels(ClassLoader cl) {
        try {
            Object shaper = callAny(callAny(client(cl), ITEM_RENDERER), SHAPER);
            Object items = items(cl);
            Class<?> mrl;
            try {
                mrl = Class.forName("net.minecraft.client.resources.model.ModelResourceLocation", true, cl);
            } catch (ClassNotFoundException fabric) {
                mrl = Class.forName("net.minecraft.class_1091", true, cl);
            }
            int added = 0;
            for (Object item : (Iterable<?>) items) {
                if (typed(shaper, ITEM_MODEL, item) != null) continue;
                Object key = typed(items, KEY, item);
                if (key == null || key.toString().equals("minecraft:air")) continue;
                Object location;
                try {
                    location = mrl.getMethod("inventory", key.getClass()).invoke(null, key);
                } catch (NoSuchMethodException older) {
                    location = mrl.getConstructor(key.getClass(), String.class).newInstance(key, "inventory");
                }
                typed(shaper, REGISTER_MODEL, item, location);
                added++;
            }
            if (added > 0) System.out.println("[ResinCraft] live mods: " + added + " item models added");
        } catch (NoSuchMethodException newer) {
            // 1.21.4 and on: nothing to add.
        } catch (Throwable e) {
            System.out.println("[ResinCraft] live mods: item models not added (" + e + ")");
        }
    }

    /** The world data reload started last: done once the server has the new data (or gave up). */
    private static volatile java.util.concurrent.CompletableFuture<Void> reloading = java.util.concurrent.CompletableFuture.completedFuture(null);

    /**
     * Waits (a minute at most) for a world data reload in progress. Adding a mod changes the game's registries, which
     * the server goes through as a reload ends: the next mod waits for the reload the one before started.
     */
    static void awaitReload() {
        try {
            reloading.get(60, java.util.concurrent.TimeUnit.SECONDS);
        } catch (Throwable ignored) {
        }
        // So does the client's resource reload: models made while the next mod adds blocks would miss its files.
        try {
            resources.get(60, java.util.concurrent.TimeUnit.SECONDS);
        } catch (Throwable ignored) {
        }
    }

    /** The client's resource reload started last. */
    private static volatile java.util.concurrent.CompletableFuture<?> resources = java.util.concurrent.CompletableFuture.completedFuture(null);

    /**
     * Holds the open world's server still (between two ticks) until the returned Runnable is run, so it never runs a
     * mod half added: its mixins go into the game's classes before its configs are read, and a server tick in between
     * (AE2's ChunkMap mixin reads its config) stops the game. Nothing to hold without a world, or if the server doesn't
     * come to it within 5 seconds.
     */
    static Runnable holdServer(ClassLoader cl) {
        try {
            Object server = server(client(cl));
            if (!(server instanceof java.util.concurrent.Executor)) return () -> {};
            java.util.concurrent.CountDownLatch parked = new java.util.concurrent.CountDownLatch(1);
            java.util.concurrent.CountDownLatch go = new java.util.concurrent.CountDownLatch(1);
            ((java.util.concurrent.Executor) server).execute(() -> {
                parked.countDown();
                try {
                    go.await(2, java.util.concurrent.TimeUnit.MINUTES);
                } catch (InterruptedException ignored) {
                }
            });
            parked.await(5, java.util.concurrent.TimeUnit.SECONDS);
            return go::countDown;
        } catch (Throwable e) {
            return () -> {};
        }
    }

    /** Keeps `reload` (what reloading the client's resources returned) for the next mod to wait for. */
    static void resourcesReloading(Object reload) {
        if (reload instanceof java.util.concurrent.CompletableFuture) resources = (java.util.concurrent.CompletableFuture<?>) reload;
    }

    private static final String[] RELOAD = {"reloadResourcePacks", "method_1521", "m_91391_"};

    /*
     * Several mods and resource packs at once ("hold", the adds and packs, "flush"): each would reload the game's
     * resources (and the world's data) again, a few seconds of loading screen every time. While the launcher holds,
     * those reloads are only noted; the flush does each once, for all of them.
     */
    private static boolean holding;
    private static boolean heldResources;
    private static boolean heldData;
    private static final java.util.List<java.util.function.Consumer<Object>> afterResources = new java.util.ArrayList<>();
    private static ClassLoader heldBy;
    private static volatile long lastAsk;
    private static Thread watch;

    /** "hold": reloads wait for the flush. If the launcher never sends it (it stopped), it comes by itself a while later. */
    static synchronized void hold(ClassLoader cl) {
        holding = true;
        heldBy = cl;
        asked();
        if (watch != null) return;
        watch = new Thread(() -> {
            while (true) {
                try {
                    Thread.sleep(2000);
                    ClassLoader by;
                    synchronized (World.class) {
                        if (!holding || System.nanoTime() - lastAsk < 45_000_000_000L) continue;
                        by = heldBy;
                    }
                    System.out.println("[ResinCraft] live mods: no flush came, reloading now");
                    Agent.onGame(client(by), () -> flush(by));
                } catch (Throwable ignored) {
                }
            }
        }, "ResinCraft live mods flush");
        watch.setDaemon(true);
        watch.start();
    }

    /** A request came: the launcher is still at it. */
    static void asked() {
        lastAsk = System.nanoTime();
    }

    /** Reloads the client's resources (as F3+T), now or at the flush; `then` gets what the reload returned. */
    static void reloadResources(ClassLoader cl, java.util.function.Consumer<Object> then) throws Exception {
        synchronized (World.class) {
            if (holding) {
                heldResources = true;
                if (then != null) afterResources.add(then);
                return;
            }
        }
        itemModels(cl);
        Object reload = callAny(client(cl), RELOAD);
        System.out.println("[ResinCraft] live mods: resources reloading");
        resourcesReloading(reload);
        if (then != null) then.accept(reload);
    }

    /** "flush" (on the game's thread): the reloads held back, once each. */
    static String flush(ClassLoader cl) throws Exception {
        boolean res;
        boolean data;
        java.util.List<java.util.function.Consumer<Object>> then;
        synchronized (World.class) {
            holding = false;
            res = heldResources;
            data = heldData;
            heldResources = false;
            heldData = false;
            then = new java.util.ArrayList<>(afterResources);
            afterResources.clear();
        }
        if (res) {
            itemModels(cl);
            Object reload = callAny(client(cl), RELOAD);
            System.out.println("[ResinCraft] live mods: resources reloading (once for all)");
            resourcesReloading(reload);
            for (java.util.function.Consumer<Object> c : then) {
                try {
                    c.accept(reload);
                } catch (Throwable e) {
                    System.out.println("[ResinCraft] live mods: after the reload: " + e);
                }
            }
        }
        if (data) reloadData(cl);
        return "ok";
    }

    private static final String[] REPOSITORY = {"getResourcePackRepository", "method_1520", "m_91099_"};
    private static final String[] RESCAN = {"reload", "method_14445", "m_10506_"};
    private static final String[] SELECTED = {"getSelectedIds", "method_29210", "m_10523_"};
    private static final String[] AVAILABLE = {"isAvailable", "method_29207", "m_10515_"};
    private static final String[] SELECT = {"setSelected", "method_14447", "m_10509_"};
    private static final String[] SAVE = {"save", "method_1640", "m_92169_"};
    private static final String[] PACK_LIST = {"resourcePacks", "field_1887", "f_92117_"};

    /**
     * "packs <names>" (on the game's thread): resource packs just put in the resourcepacks folder (by file or folder
     * name, comma separated) are switched on, on top of the others, as the Resource Packs screen does, and kept on in
     * the options. Says the names it couldn't find (not a pack, or not made for this game).
     */
    @SuppressWarnings("unchecked")
    static String packs(ClassLoader cl, String names) throws Exception {
        Object mc = client(cl);
        Object repo = callAny(mc, REPOSITORY);
        callAny(repo, RESCAN);
        java.util.List<String> selected = new java.util.ArrayList<>((java.util.Collection<String>) callAny(repo, SELECTED));
        Object options = null;
        for (Class<?> c = mc.getClass(); c != null && options == null; c = c.getSuperclass()) {
            for (java.lang.reflect.Field f : c.getDeclaredFields()) {
                String t = f.getType().getName();
                if (Modifier.isStatic(f.getModifiers()) || !(t.equals("net.minecraft.client.Options") || t.equals("net.minecraft.class_315"))) continue;
                f.setAccessible(true);
                options = f.get(mc);
                break;
            }
        }
        java.util.List<String> kept = null;
        if (options != null) {
            for (String n : PACK_LIST) {
                try {
                    java.lang.reflect.Field f = options.getClass().getField(n);
                    kept = (java.util.List<String>) f.get(options);
                    break;
                } catch (NoSuchFieldException other) {
                    // The next name.
                }
            }
        }
        java.util.List<String> on = new java.util.ArrayList<>();
        java.util.List<String> missing = new java.util.ArrayList<>();
        for (String name : names.split(",")) {
            name = name.trim();
            if (name.isEmpty()) continue;
            String id = "file/" + name;
            if (!Boolean.TRUE.equals(callAny(repo, AVAILABLE, id))) {
                missing.add(name);
                continue;
            }
            if (!selected.contains(id)) selected.add(id);
            if (kept != null && !kept.contains(id)) kept.add(id);
            on.add(name);
        }
        if (on.isEmpty()) return missing.isEmpty() ? "ok" : "ok\tmissing\t" + String.join(",", missing);
        callAny(repo, SELECT, selected);
        if (options != null) callAny(options, SAVE);
        System.out.println("[ResinCraft] live mods: resource packs on: " + on);
        reloadResources(cl, null);
        return missing.isEmpty() ? "ok" : "ok\tmissing\t" + String.join(",", missing);
    }

    private static void run(Object server, String text) {
        run(server, text, null);
    }

    /** `done` (if any) completes once the command ran: /reload holds the server until the reload is over. */
    private static void run(Object server, String text, java.util.concurrent.CompletableFuture<Void> done) {
        ((java.util.concurrent.Executor) server).execute(() -> {
            try {
                Object commands = invoke(server, server.getClass(), COMMANDS);
                Object source = invoke(server, server.getClass(), SOURCE);
                invoke(commands, commands.getClass(), PERFORM, source, text);
            } catch (Throwable e) {
                System.out.println("[ResinCraft] live mods: command failed: " + text + " (" + e + ")");
            } finally {
                if (done != null) done.complete(null);
            }
        });
    }

    /** The first method of `names` that `target` has, called with `args`. */
    static Object callAny(Object target, String[] names, Object... args) throws Exception {
        return invoke(target, target.getClass(), names, args);
    }

    /** Calls the first method of `names` that takes args.length arguments, on `target` (null: a static one of `type`). */
    private static Object invoke(Object target, Class<?> type, String[] names, Object... args) throws Exception {
        for (String name : names) {
            for (Class<?> c = type; c != null; c = c.getSuperclass()) {
                for (Method m : c.getDeclaredMethods()) {
                    if (!m.getName().equals(name) || m.getParameterCount() != args.length) continue;
                    if ((target == null) != Modifier.isStatic(m.getModifiers())) continue;
                    m.setAccessible(true);
                    try {
                        return m.invoke(target, args);
                    } catch (java.lang.reflect.InvocationTargetException e) {
                        throw e.getCause() instanceof Exception ? (Exception) e.getCause() : e;
                    }
                }
            }
            // Default methods of its interfaces (packId on 1.21).
            for (Method m : type.getMethods()) {
                if (!m.isDefault() || !m.getName().equals(name) || m.getParameterCount() != args.length || target == null) continue;
                try {
                    return m.invoke(target, args);
                } catch (java.lang.reflect.InvocationTargetException e) {
                    throw e.getCause() instanceof Exception ? (Exception) e.getCause() : e;
                }
            }
        }
        throw new NoSuchMethodException(type.getName() + "." + names[0]);
    }
}
