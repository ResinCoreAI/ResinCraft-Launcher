package livetest;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;

public class LiveTest implements ModInitializer, ClientModInitializer {
    @Override
    public void onInitialize() {
        System.out.println("LIVETEST init");
    }

    @Override
    public void onInitializeClient() {
        ClientTickEvents.END_CLIENT_TICK.register(new Ticker());
        System.out.println("LIVETEST client init");
    }
}
