package livetest;

import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.minecraft.class_310;

/** A named class (not a lambda), so its jar is plain to see. Prints every 40 client ticks (about 2 s). */
public class Ticker implements ClientTickEvents.EndTick {
    private int ticks;

    @Override
    public void onEndTick(class_310 client) {
        if (++ticks % 40 == 0) System.out.println("LIVETEST tick " + ticks);
    }
}
