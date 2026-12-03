package livetest;

import net.fabricmc.fabric.api.event.Event;
import net.minecraft.resources.Identifier;

/** Built into its own jar by test.sh: plays a mod whose listeners the agent takes out and puts back. */
public final class Listener {
    public static void hook(Event<Runnable> event, Runnable onHit) {
        event.register(() -> onHit.run());
        // One in a phase of its own, after the default one.
        Identifier late = Identifier.fromNamespaceAndPath("livetest", "late");
        event.addPhaseOrdering(Event.DEFAULT_PHASE, late);
        event.register(late, new Runnable() {
            @Override
            public void run() {
                onHit.run();
            }
        });
    }
}
