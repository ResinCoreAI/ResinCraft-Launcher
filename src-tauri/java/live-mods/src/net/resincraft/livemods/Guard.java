package net.resincraft.livemods;

import java.lang.reflect.Array;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Semaphore;

/**
 * The crash guard on NeoForge and Forge, as Agent.guard is on Fabric: a mod added live has its event listeners wrapped,
 * so an error in one doesn't crash the game. The mod is turned off instead (its listeners do nothing from then on), and
 * Agent.GUARD_LINE tells the launcher, which turns its file off and says why.
 *
 * A bus keeps each listener twice: by what registered it (a class, an object, a lambda), which is how the mod's are
 * told apart (their classes are in the mod's module), and in its lists per event, which it calls. The wrapper takes the
 * listener's place in both. NeoForge's bus (8) calls an abstract class, EventListener, wrapped by its own
 * ConsumerEventHandler; Forge's (6) an interface, IEventListener, wrapped by a proxy.
 */
final class Guard {
    private Guard() {}

    /** Wrappers made, so a listener is wrapped once however often the buses are gone through. */
    private static final Set<Object> WRAPPERS = Collections.synchronizedSet(Collections.newSetFromMap(new IdentityHashMap<>()));
    /** Mods (their path in the mods folder) that failed: their wrappers do nothing. */
    private static final Set<String> OFF = Collections.synchronizedSet(new HashSet<>());

    /** Wraps the listeners of `modules` (one mod's, at `key`) on these buses; says how many it wrapped. */
    static int guard(Collection<Object> buses, Set<Module> modules, String key) {
        int wrapped = 0;
        for (Object bus : buses) {
            if (bus == null) continue;
            try {
                wrapped += guardBus(bus, modules, key);
            } catch (Throwable e) {
                System.out.println("[ResinCraft] live mods: listeners not guarded on " + bus.getClass().getName() + " (" + e + ")");
            }
        }
        return wrapped;
    }

    @SuppressWarnings("unchecked")
    private static int guardBus(Object bus, Set<Module> modules, String key) throws Exception {
        Map<Object, List<Object>> byTarget = (Map<Object, List<Object>>) field(bus.getClass(), "listeners").get(bus);
        Map<Object, Object> swap = new IdentityHashMap<>();
        for (Map.Entry<Object, List<Object>> e : byTarget.entrySet()) {
            Object target = e.getKey();
            Class<?> c = target instanceof Class ? (Class<?>) target : target.getClass();
            if (!modules.contains(c.getModule())) continue;
            List<Object> ls = e.getValue();
            synchronized (ls) {
                for (int i = 0; i < ls.size(); i++) {
                    Object l = ls.get(i);
                    if (WRAPPERS.contains(l)) continue;
                    Object w = wrap(bus, l, key);
                    swap.put(l, w);
                    ls.set(i, w);
                }
            }
        }
        if (swap.isEmpty()) return 0;
        for (Object list : lists(bus)) replace(list, swap);
        return swap.size();
    }

    /** The bus's lists of listeners per event: its own (NeoForge), or every bus's together (Forge). */
    private static List<Object> lists(Object bus) throws Exception {
        List<Object> out = new ArrayList<>();
        Field own = fieldOrNull(bus.getClass(), "listenerLists");
        if (own != null) {
            // NeoForge: a LockHelper around the map of event class → ListenerList.
            Object helper = own.get(bus);
            Object map = helper instanceof Map ? helper : field(helper.getClass(), "backingMap").get(helper);
            synchronized (map) {
                out.addAll(((Map<?, ?>) map).values());
            }
            return out;
        }
        // Forge: one ListenerList per event class for all buses, each with an instance per bus.
        Class<?> type = Class.forName(bus.getClass().getPackage().getName() + ".ListenerList", true, bus.getClass().getClassLoader());
        List<?> all = (List<?>) field(type, "allLists").get(null);
        synchronized (type) {
            for (Object list : new ArrayList<>(all)) {
                Object insts = field(type, "lists").get(list);
                if (insts == null) continue;
                for (int i = 0; i < Array.getLength(insts); i++) {
                    Object inst = Array.get(insts, i);
                    if (inst != null) out.add(inst);
                }
            }
        }
        return out;
    }

    /** Puts the wrappers in the listeners' places in one list (its lists per priority), then has it rebuilt. */
    @SuppressWarnings("unchecked")
    private static void replace(Object list, Map<Object, Object> swap) throws Exception {
        Object priorities = field(list.getClass(), "priorities").get(list);
        List<List<Object>> each = new ArrayList<>();
        if (priorities instanceof List) {
            for (Object p : (List<?>) priorities) each.add((List<Object>) p);
        } else {
            for (int i = 0; i < Array.getLength(priorities); i++) each.add((List<Object>) Array.get(priorities, i));
        }
        Field lockField = fieldOrNull(list.getClass(), "writeLock");
        Semaphore lock = lockField == null ? null : (Semaphore) lockField.get(list);
        boolean changed = false;
        if (lock != null) lock.acquireUninterruptibly();
        try {
            for (List<Object> p : each) {
                if (p == null) continue;
                for (int i = 0; i < p.size(); i++) {
                    Object w = swap.get(p.get(i));
                    if (w != null) {
                        p.set(i, w);
                        changed = true;
                    }
                }
            }
        } finally {
            if (lock != null) lock.release();
        }
        if (changed) {
            Method rebuild = method(list.getClass(), "forceRebuild");
            rebuild.invoke(list);
        }
    }

    /** A listener that calls `l` and turns the mod off if it throws. */
    private static Object wrap(Object bus, Object l, String key) throws Exception {
        ClassLoader loader = bus.getClass().getClassLoader();
        Object w;
        try {
            // NeoForge: its own wrapper of a Consumer.
            Class<?> type = Class.forName("net.neoforged.bus.ConsumerEventHandler", true, loader);
            Class<?> checked = Class.forName("net.neoforged.bus.ConsumerEventHandler$WithPredicate", true, loader);
            Class<?> wrapper = Class.forName("net.neoforged.bus.IWrapperListener", true, loader);
            if (wrapper.isInstance(l)) {
                // A listener with a check in front (not for cancelled events: a lambda's WithPredicate, a
                // @SubscribeEvent method's SubscribeEventListener), which the bus takes off for events that can't be
                // cancelled, calling the listener without it. The wrapper is one of those too: its check calls the
                // whole listener (check and all) guarded and says no, so for cancellable events the listener runs
                // once, as it did; without the check it is the guarded listener without its own.
                Object without = method(wrapper, "getWithoutCheck").invoke(l);
                java.util.function.Consumer<Object> whole = guarded(l, key);
                java.util.function.Predicate<Object> runs = event -> {
                    whole.accept(event);
                    return false;
                };
                Constructor<?> make = checked.getConstructor(java.util.function.Consumer.class, java.util.function.Predicate.class);
                w = make.newInstance(guarded(without, key), runs);
            } else {
                w = type.getConstructor(java.util.function.Consumer.class).newInstance(guarded(l, key));
            }
        } catch (ClassNotFoundException forge) {
            Class<?> type = Class.forName("net.minecraftforge.eventbus.api.IEventListener", true, loader);
            w = Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] {type}, (proxy, m, args) -> {
                if (m.getDeclaringClass() == Object.class) {
                    switch (m.getName()) {
                        case "equals": return proxy == args[0];
                        case "hashCode": return System.identityHashCode(proxy);
                        case "toString": return "ResinCraft guard for " + l;
                        default: return m.invoke(l, args);
                    }
                }
                if (!m.getName().equals("invoke")) return m.invoke(l, args);
                if (OFF.contains(key)) return null;
                try {
                    return m.invoke(l, args);
                } catch (InvocationTargetException failed) {
                    fail(key, failed.getCause());
                    return null;
                }
            });
        }
        WRAPPERS.add(w);
        return w;
    }

    /** Calls NeoForge listener `l` with each event while its mod is on; an error turns the mod off. */
    private static java.util.function.Consumer<Object> guarded(Object l, String key) throws NoSuchMethodException {
        Method invoke = method(l.getClass(), "invoke");
        return event -> {
            if (OFF.contains(key)) return;
            try {
                invoke.invoke(l, event);
            } catch (InvocationTargetException failed) {
                fail(key, failed.getCause());
            } catch (Throwable failed) {
                fail(key, failed);
            }
        };
    }

    /** A live mod's listener threw: the mod is off from now on, and the launcher is told (once). */
    private static void fail(String key, Throwable why) {
        if (!OFF.add(key)) return;
        System.out.println("[ResinCraft] live mods: a listener of " + key + " failed, the mod is turned off:");
        why.printStackTrace(System.out);
        System.out.println(Agent.GUARD_LINE + key + "\t" + oneLine(why));
        System.out.flush();
    }

    private static String oneLine(Throwable t) {
        String m = t.getMessage();
        return (t.getClass().getSimpleName() + (m == null ? "" : ": " + m)).replace('\t', ' ').replace('\n', ' ').replace('\r', ' ');
    }

    private static Field field(Class<?> type, String name) throws NoSuchFieldException {
        Field f = fieldOrNull(type, name);
        if (f == null) throw new NoSuchFieldException(type.getName() + "." + name);
        return f;
    }

    private static Field fieldOrNull(Class<?> type, String name) {
        for (Class<?> c = type; c != null; c = c.getSuperclass()) {
            for (Field f : c.getDeclaredFields()) {
                if (f.getName().equals(name)) return Neo.reach(f, c);
            }
        }
        return null;
    }

    /** The no-argument method `name` ("forceRebuild"), or the one-argument "invoke", of `type` or its parents. */
    private static Method method(Class<?> type, String name) throws NoSuchMethodException {
        int args = name.equals("invoke") ? 1 : 0;
        for (Class<?> c = type; c != null; c = c.getSuperclass()) {
            for (Method m : c.getDeclaredMethods()) {
                if (m.getName().equals(name) && m.getParameterCount() == args && !Modifier.isStatic(m.getModifiers()) && !m.isBridge()) {
                    return Neo.reach(m, c);
                }
            }
        }
        throw new NoSuchMethodException(type.getName() + "." + name);
    }
}
