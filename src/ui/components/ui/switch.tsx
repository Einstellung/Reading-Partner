// shadcn/ui Switch drawn at the proportions people already know from the
// system: a 40×24 track with a 20px thumb inset 2px all round (iOS's 51×31,
// scaled). The thumb rides the app's spring, and under the finger it stretches
// toward the side it is about to travel to — the press is visible before the
// release, as on the system switch.
//
// The track stays 24px tall — it reads as a switch, not as a 44px slab — so
// HIT_44 carries the touch target as a centred pseudo-element instead.
//
// forwardRef, like every wrapper here: React 18 drops a ref given to a plain
// function component and warns only in a development build (docs/pitfall/95).
import * as SwitchPrimitive from "@radix-ui/react-switch";
import * as React from "react";

import { HIT_44 } from "@/ui/components/base/buttons";
import { cn } from "@/ui/components/lib/utils";

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitive.Root>,
  React.ComponentProps<typeof SwitchPrimitive.Root>
>(function Switch({ className, ...props }, ref) {
  return (
    <SwitchPrimitive.Root
      ref={ref}
      data-slot="switch"
      className={cn(
        "group/switch relative inline-flex h-6 w-10 flex-none cursor-pointer items-center rounded-full p-0.5 outline-none",
        "transition-colors duration-base ease-standard motion-reduce:transition-none",
        // The off track is the app's own grey, not a palette step: neutral-300
        // is an oklch value that lands a shade lighter.
        "data-[state=checked]:bg-primary data-[state=unchecked]:bg-muted-strong",
        "focus-visible:ring-2 focus-visible:ring-accent-line/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "disabled:cursor-default disabled:opacity-40",
        HIT_44,
        className,
      )}
      {...props}
    >
      {/* Off: left edge at 0. On: right edge at the track's inner 36px, so the
          resting x is 16px, and 12px while the pressed thumb is 24px wide. */}
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block h-5 w-5 rounded-full bg-background shadow-raised",
          "transition-[translate,width] duration-spring ease-spring motion-reduce:transition-none",
          "data-[state=checked]:translate-x-4",
          "group-enabled/switch:group-active/switch:w-6 data-[state=checked]:group-enabled/switch:group-active/switch:translate-x-3",
          "motion-reduce:group-active/switch:w-5 motion-reduce:data-[state=checked]:group-active/switch:translate-x-4",
        )}
      />
    </SwitchPrimitive.Root>
  );
});

export { Switch };
