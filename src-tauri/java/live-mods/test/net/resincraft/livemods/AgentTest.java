package net.resincraft.livemods;

import java.nio.file.Paths;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import net.fabricmc.fabric.api.event.Event;
import net.fabricmc.fabric.api.event.EventFactory;

/** Runs the agent's take/restore on Fabric API's real event classes (test.sh). */
public final class AgentTest {
    public static void main(String[] args) throws Exception {
        String modJar = args[0];
        Event<Runnable> event = EventFactory.createArrayBacked(Runnable.class, ls -> () -> {
            for (Runnable r : ls) r.run();
        });
        AtomicInteger mod = new AtomicInteger();
        AtomicInteger own = new AtomicInteger();
        AtomicBoolean boom = new AtomicBoolean();
        event.register(own::incrementAndGet);
        Class.forName("livetest.Listener").getMethod("hook", Event.class, Runnable.class).invoke(null, event, (Runnable) () -> {
            if (boom.get()) throw new IllegalStateException("boom");
            mod.incrementAndGet();
        });
        ClassLoader loader = AgentTest.class.getClassLoader();

        event.invoker().run();
        check("before", mod.get() == 2 && own.get() == 1, mod, own);

        List<Object[]> taken = Agent.take(loader, Agent.norm(Paths.get(modJar).toString()));
        check("taken", taken.size() == 2, mod, own);
        event.invoker().run();
        check("off", mod.get() == 2 && own.get() == 2, mod, own);

        Agent.restore(loader, taken);
        event.invoker().run();
        check("back on", mod.get() == 4 && own.get() == 3, mod, own);

        // Nothing from another jar is touched.
        check("other jar", Agent.take(loader, Agent.norm("nowhere.jar")).isEmpty(), mod, own);
        event.invoker().run();
        check("still on", mod.get() == 6 && own.get() == 4, mod, own);
        // Guarded: the mod's listeners throwing takes the mod out instead of reaching the game.
        String key = Agent.norm(Paths.get(modJar).toString());
        Agent.guard(loader, key);
        event.invoker().run();
        check("guarded", mod.get() == 8 && own.get() == 5, mod, own);
        boom.set(true);
        event.invoker().run();
        check("failed", own.get() == 6, mod, own);
        boom.set(false);
        int before = mod.get();
        event.invoker().run();
        check("taken out", mod.get() == before && own.get() == 7, mod, own);
        System.out.println("PASS");
    }

    private static void check(String step, boolean ok, AtomicInteger mod, AtomicInteger own) {
        if (!ok) {
            System.out.println("FAIL at " + step + ": mod " + mod.get() + ", own " + own.get());
            System.exit(1);
        }
    }
}
