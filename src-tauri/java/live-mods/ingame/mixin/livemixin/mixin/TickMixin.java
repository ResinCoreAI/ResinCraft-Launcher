package livemixin.mixin;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * A mixin into MinecraftClient (class_310), which the game loaded long before this mod is added: tick() is
 * method_1574 at runtime (intermediary names, so no refmap). It adds a field and a method to the class, which only a
 * JetBrains Runtime's enhanced redefinition allows on a loaded class. Prints "LIVEMIXIN tick N" every 40 ticks.
 */
@Mixin(targets = "net.minecraft.class_310", remap = false)
public abstract class TickMixin {
    @Unique
    private int livemixinTicks;

    @Inject(method = "method_1574()V", at = @At("HEAD"), remap = false)
    private void livemixin$onTick(CallbackInfo ci) {
        if (++livemixinTicks % 40 == 0) System.out.println("LIVEMIXIN tick " + livemixinTicks);
    }
}
