package net.minecraftforge.eventbus.api;

/** Stub: the one method the test mod calls. */
public interface IEventBus {
    <T extends Event> void addListener(EventPriority priority, boolean receiveCancelled, Class<T> type, java.util.function.Consumer<T> listener);
}
