package net.minecraft.resources;

/** Stand-in for Minecraft's Identifier: the only Minecraft class Fabric API's events use (test.sh only). */
public final class Identifier {
    private final String id;

    private Identifier(String id) {
        this.id = id;
    }

    public static Identifier fromNamespaceAndPath(String namespace, String path) {
        return new Identifier(namespace + ":" + path);
    }

    @Override
    public boolean equals(Object o) {
        return o instanceof Identifier && ((Identifier) o).id.equals(id);
    }

    @Override
    public int hashCode() {
        return id.hashCode();
    }

    @Override
    public String toString() {
        return id;
    }
}
