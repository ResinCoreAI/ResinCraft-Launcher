package net.resincraft.lanoffline;

import java.lang.classfile.ClassFile;
import java.lang.classfile.ClassHierarchyResolver;
import java.lang.classfile.ClassModel;
import java.lang.classfile.ClassTransform;
import java.lang.classfile.CodeBuilder;
import java.lang.classfile.CodeElement;
import java.lang.classfile.CodeTransform;
import java.lang.constant.ClassDesc;
import java.lang.constant.ConstantDescs;
import java.lang.constant.MethodTypeDesc;
import java.lang.instrument.ClassFileTransformer;
import java.lang.instrument.Instrumentation;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.ProtectionDomain;
import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.UnaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Skins in a world that lets offline players in. A server that doesn't check accounts doesn't ask Mojang about the
 * players either, and that answer is where their skins come from, so everyone joined as Steve or Alex. This puts the
 * skin back: as a player logs in without one, it's looked up by name from Mojang (the same signed answer an online
 * server gets) and added to their profile. Nothing else about the player changes.
 *
 * Loaded by {@link Agent} on Java 24 and newer (it uses the JDK's class-file API); the game's code reaches it through
 * a system property holding a {@link UnaryOperator}, so nothing in the game needs to see this class.
 */
final class Skins implements ClassFileTransformer {
    static final String KEY = "resincraft.lanoffline.skins";
    private static final String TARGET = "net/minecraft/server/network/ServerLoginPacketListenerImpl";
    private static final String PROFILE = "com.mojang.authlib.GameProfile";
    private static final Pattern NAME = Pattern.compile("[A-Za-z0-9_]{1,16}");
    private static final Pattern ID = Pattern.compile("\"id\"\\s*:\\s*\"([0-9a-fA-F]{32})\"");
    private static final Pattern VALUE = Pattern.compile("\"value\"\\s*:\\s*\"([A-Za-z0-9+/=]+)\"");
    private static final Pattern SIGNATURE = Pattern.compile("\"signature\"\\s*:\\s*\"([A-Za-z0-9+/=]+)\"");
    /** A name with no skin (or a failed lookup) is asked again after this long. */
    private static final long MISS_MS = 5 * 60 * 1000;
    private static final Duration TIMEOUT = Duration.ofSeconds(3);

    /** By lower-case name: {value, signature}, or {} with when the miss was. */
    private static final Map<String, Object[]> CACHE = new ConcurrentHashMap<>();
    private static HttpClient http;

    static void install(Instrumentation inst) {
        System.getProperties().put(KEY, (UnaryOperator<Object>) Skins::fill);
        inst.addTransformer(new Skins());
    }

    @Override
    public byte[] transform(ClassLoader loader, String name, Class<?> redefined, ProtectionDomain pd, byte[] bytes) {
        if (!TARGET.equals(name)) {
            return null;
        }
        try {
            ClassFile cf = ClassFile.of(ClassFile.ClassHierarchyResolverOption.of(
                    ClassHierarchyResolver.defaultResolver().orElse(ClassHierarchyResolver.ofResourceParsing(loader))));
            byte[] out = patch(cf, cf.parse(bytes));
            if (out == null) {
                System.out.println("[ResinCraft] LAN offline skins unsupported");
            } else {
                System.out.println("[ResinCraft] LAN offline skins on");
            }
            return out;
        } catch (Throwable e) {
            System.out.println("[ResinCraft] LAN offline skins unsupported");
            return null;
        }
    }

    /**
     * The login listener with `profile = skins.apply(profile)` first thing in the method that takes an offline
     * player's profile (startOfflineClientVerification in 26.4; startClientVerification, which online players pass
     * through too, before). Null when neither is there.
     */
    static byte[] patch(ClassFile cf, ClassModel cm) {
        boolean[] hit = {false};
        byte[] out = cf.transformClass(cm, ClassTransform.transformingMethodBodies(
                m -> (m.methodName().equalsString("startOfflineClientVerification") || m.methodName().equalsString("startClientVerification"))
                        && m.methodType().equalsString("(Lcom/mojang/authlib/GameProfile;)V")
                        && (m.flags().flagsMask() & ClassFile.ACC_STATIC) == 0,
                new CodeTransform() {
                    @Override
                    public void atStart(CodeBuilder b) {
                        hit[0] = true;
                        ClassDesc operator = ClassDesc.of("java.util.function.UnaryOperator");
                        ClassDesc properties = ClassDesc.of("java.util.Properties");
                        b.invokestatic(ClassDesc.of("java.lang.System"), "getProperties", MethodTypeDesc.of(properties));
                        b.loadConstant(KEY);
                        b.invokevirtual(properties, "get", MethodTypeDesc.of(ConstantDescs.CD_Object, ConstantDescs.CD_Object));
                        b.checkcast(operator);
                        b.aload(1);
                        b.invokeinterface(operator, "apply", MethodTypeDesc.of(ConstantDescs.CD_Object, ConstantDescs.CD_Object));
                        b.checkcast(ClassDesc.of(PROFILE));
                        b.astore(1);
                    }

                    @Override
                    public void accept(CodeBuilder b, CodeElement e) {
                        b.with(e);
                    }
                }));
        return hit[0] ? out : null;
    }

    /** The profile with its skin added, or as it was (it has one already, nobody has that name, or anything failed). */
    static Object fill(Object profile) {
        try {
            Class<?> gp = profile.getClass();
            Object props = gp.getMethod("properties").invoke(profile);
            if ((Boolean) props.getClass().getMethod("containsKey", Object.class).invoke(props, "textures")) {
                return profile;
            }
            String name = (String) gp.getMethod("name").invoke(profile);
            String[] skin = skinOf(name);
            if (skin == null) {
                return profile;
            }
            ClassLoader l = gp.getClassLoader();
            Class<?> property = Class.forName("com.mojang.authlib.properties.Property", false, l);
            Class<?> map = Class.forName("com.mojang.authlib.properties.PropertyMap", false, l);
            Class<?> multimap = Class.forName("com.google.common.collect.Multimap", false, l);
            Object all = Class.forName("com.google.common.collect.LinkedHashMultimap", false, l).getMethod("create", multimap).invoke(null, props);
            multimap.getMethod("put", Object.class, Object.class)
                    .invoke(all, "textures", property.getConstructor(String.class, String.class, String.class).newInstance("textures", skin[0], skin[1]));
            Object filled = map.getConstructor(multimap).newInstance(all);
            return gp.getConstructor(UUID.class, String.class, map).newInstance(gp.getMethod("id").invoke(profile), name, filled);
        } catch (Throwable e) {
            return profile;
        }
    }

    /** {value, signature} of the skin Mojang has for this name, cached; null when there's none. */
    static String[] skinOf(String name) {
        if (name == null || !NAME.matcher(name).matches()) {
            return null;
        }
        String key = name.toLowerCase(Locale.ROOT);
        Object[] hit = CACHE.get(key);
        long now = System.currentTimeMillis();
        if (hit != null && hit.length == 2) {
            return new String[] {(String) hit[0], (String) hit[1]};
        }
        if (hit != null && now - (Long) hit[0] < MISS_MS) {
            return null;
        }
        String[] skin = lookup(name);
        CACHE.put(key, skin == null ? new Object[] {now} : new Object[] {skin[0], skin[1]});
        return skin;
    }

    private static synchronized HttpClient http() {
        if (http == null) {
            http = HttpClient.newBuilder().connectTimeout(TIMEOUT).followRedirects(HttpClient.Redirect.NEVER).build();
        }
        return http;
    }

    private static String get(String url) throws Exception {
        HttpResponse<String> r = http().send(HttpRequest.newBuilder(URI.create(url)).timeout(TIMEOUT).header("Accept", "application/json").GET().build(),
                HttpResponse.BodyHandlers.ofString());
        return r.statusCode() == 200 ? r.body() : null;
    }

    private static String[] lookup(String name) {
        try {
            String who = get("https://api.minecraftservices.com/minecraft/profile/lookup/name/" + name);
            Matcher id = who == null ? null : ID.matcher(who);
            if (id == null || !id.find()) {
                return null;
            }
            String body = get("https://sessionserver.mojang.com/session/minecraft/profile/" + id.group(1) + "?unsigned=false");
            if (body == null || !body.contains("\"textures\"")) {
                return null;
            }
            Matcher v = VALUE.matcher(body);
            Matcher s = SIGNATURE.matcher(body);
            return v.find() && s.find() ? new String[] {v.group(1), s.group(1)} : null;
        } catch (Throwable e) {
            return null;
        }
    }
}
