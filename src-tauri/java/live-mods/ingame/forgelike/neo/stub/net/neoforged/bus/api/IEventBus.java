package net.neoforged.bus.api;

/** Stub: the one method the test mod calls. */
public interface IEventBus {
    <T extends Event> void addListener(Class<T> type, java.util.function.Consumer<T> listener);
}
