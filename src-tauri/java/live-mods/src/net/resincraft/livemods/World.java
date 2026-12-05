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
        try {
            if (!hasData(jar) && !viewer(jar)) return;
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
        Object server = server(client(cl));
        if (server == null) return "fail\tno-world";
        run(server, text);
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

    /** Keeps `reload` (what reloading the client's resources returned) for the next mod to wait for. */
    static void resourcesReloading(Object reload) {
        if (reload instanceof java.util.concurrent.CompletableFuture) resources = (java.util.concurrent.CompletableFuture<?>) reload;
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
