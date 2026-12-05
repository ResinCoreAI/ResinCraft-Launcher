package crashtest;

import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.common.NeoForge;

/** A mod whose client tick listener throws from its 100th tick on: the crash guard's case on NeoForge. */
@Mod("crashtest")
public class CrashTest {
    private int ticks;

    public CrashTest() {
        IEventBus bus = NeoForge.EVENT_BUS;
        bus.addListener(ClientTickEvent.Post.class, e -> tick());
    }

    private void tick() {
        if (++ticks >= 100) throw new IllegalStateException("crashtest boom");
        if (ticks % 40 == 0) System.out.println("CRASHTEST tick " + ticks);
    }
}
