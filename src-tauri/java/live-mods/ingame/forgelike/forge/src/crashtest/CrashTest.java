package crashtest;

import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.TickEvent;
import net.minecraftforge.eventbus.api.EventPriority;
import net.minecraftforge.fml.common.Mod;

/** A mod whose client tick listener throws from its 100th tick on (two events a tick): the crash guard's case on Forge. */
@Mod("crashtest")
public class CrashTest {
    private int ticks;

    public CrashTest() {
        MinecraftForge.EVENT_BUS.addListener(EventPriority.NORMAL, false, TickEvent.ClientTickEvent.class, e -> tick());
    }

    private void tick() {
        if (++ticks >= 200) throw new IllegalStateException("crashtest boom");
        if (ticks % 80 == 0) System.out.println("CRASHTEST tick " + ticks);
    }
}
