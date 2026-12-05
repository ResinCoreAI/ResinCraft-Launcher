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
        Object server = server(client(cl));
        if (server == null) return "fail\tno-world";
        run(server, text);
        return "ok";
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
        }
        throw new NoSuchMethodException(type.getName() + "." + names[0]);
    }
}
