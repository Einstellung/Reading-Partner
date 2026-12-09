// shadcn/ui Button, with the variant and size tables rewritten from the buttons
// this app already had rather than shadcn's defaults (docs/30). Local rules:
//
// - every size that grows with its content ends in `coarse:min-h-[44px]`, and
//   every fixed-size one in `coarse:h-11 coarse:w-11`. shadcn ships 32/36/40px,
//   which is under the touch target. It belongs here and not at the call sites,
//   which is where it used to be repeated.
// - `size="link"` carries the 44px target as HIT_44's centred pseudo-element
//   instead, because a text link inside a sentence cannot grow (docs/pitfall/75).
// - hover fills are behind `can-hover:`, so a tap never leaves one stuck on.
// - the press scale works on any pointer when motion is allowed.
// - it is a forwardRef. The generated file is written for React 19, where `ref`
//   is an ordinary prop; on React 18 a plain function component drops it and
//   says nothing in a production build (docs/pitfall/95).
// - the press is the shared spring one (`press-spring` on `transition-spring`,
//   styles.css) rather than a scale of its own, so every variant sinks and
//   comes back the way the cards do. A call site that writes its own
//   `transition-*` replaces `transition-spring` (lib/utils.ts registers it).
//   The press also follows `data-touch-pressed`, which the pointer handlers
//   below set because touch can skip :active (pitfall 813).

import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { HIT_44 } from "@/ui/components/base/buttons";
import { cn } from "@/ui/components/lib/utils";

const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-1.5 transition-spring press-spring enabled:active:opacity-85 disabled:cursor-default disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      // Colour and border only. Anything about size lives in `size`, so the two
      // compose: the same ink fill is a settings button and an info CTA.
      variant: {
        // The filled primary. The transparent border is load-bearing: it sits
        // next to `outline` buttons, which are 1px larger without it.
        default:
          "border border-transparent bg-primary text-primary-foreground can-hover:enabled:hover:bg-primary-hover",
        // The filled primary as info uses it: no border, heavier label.
        cta: "bg-primary font-medium text-primary-foreground can-hover:enabled:hover:bg-primary-hover",
        // The workhorse: bordered, on the card white so it lifts off the
        // near-white page, and a hover one step off it rather than a grey block.
        outline: "border border-border bg-card can-hover:enabled:hover:bg-muted-faint",
        // Bordered but unfilled, with a quieter label. What info's chips are.
        subtle:
          "border border-border bg-transparent text-muted-foreground can-hover:enabled:hover:bg-muted",
        // The neutral second rank: a chip, one step deeper than the panel.
        // Not tinted — the green is for lines, never for a filled control.
        secondary:
          "border border-secondary-border bg-secondary text-secondary-foreground can-hover:enabled:hover:bg-secondary-hover",
        "destructive-outline":
          "border border-destructive-border bg-background text-destructive can-hover:enabled:hover:bg-muted",
        // Filled red. The second pass adds it for AlertDialog's action, the one
        // place a destructive act is the main button of a dialog rather than an
        // inline second press.
        destructive:
          "border border-transparent bg-destructive text-destructive-foreground can-hover:enabled:hover:bg-destructive-hover",
        // No `enabled:` here, unlike the variants above: these are overridden
        // with a different fill often enough that the modifier chain has to be
        // the one a call site would write, or tailwind-merge keeps both and the
        // more specific selector wins.
        ghost: "border-0 bg-transparent can-hover:hover:bg-accent",
        // Colour stays at the call site: these read as links in running text and
        // take the colour of whatever they sit in.
        link: "border-0 bg-transparent",
        // The soft control (VISUAL rule 2): a light fill one step off the
        // ground and no border. What a page's own action and an unpicked chip
        // are: nothing on a page is a black block.
        soft: "border-0 bg-muted text-foreground can-hover:enabled:hover:bg-muted-strong",
        // The picked one in a row of soft chips: a soft tint of the accent
        // rather than ink, so the choice shows without a heavy block.
        "soft-selected":
          "border-0 bg-accent-line/22 font-medium text-accent-line can-hover:enabled:hover:bg-accent-line/28",
        // A notice that is also a control (the desktop's Update pill), beside
        // Lumen's call key and in the same material: the soft white of
        // LumenTop's call surface, with the label in the accent so it reads as
        // news rather than as one more tool.
        notice:
          "border-0 bg-popover font-medium text-accent-line shadow-[0_3px_16px_rgb(0_0_0/0.09)] can-hover:enabled:hover:bg-[color-mix(in_srgb,var(--muted)_65%,var(--popover))]",
        // Voice chat with the companion (companion/DoorChat.tsx): the blue of his light,
        // greyed where a call cannot start, and the dark end that replaces it
        // during a call (also the hang-up on his body).
        voice:
          "border-0 bg-blue-500 text-white shadow-[0_1px_6px_rgb(59_130_246/0.35)] can-hover:hover:bg-blue-600",
        "voice-off": "border-0 bg-border text-muted-foreground",
        end: "border-0 bg-foreground text-background can-hover:hover:opacity-90",
      },
      // Geometry only.
      size: {
        default: "rounded-lg px-3.5 py-2 text-sm font-medium leading-none coarse:min-h-[44px]",
        sm: "rounded-lg px-2.5 py-1.5 text-xs font-medium leading-none coarse:min-h-[44px]",
        // The reader panels' 11px controls.
        xs: "rounded-sm px-1.5 py-0.5 text-[11px] leading-none coarse:min-h-[44px] coarse:px-2.5 coarse:py-2",
        // info's inline chips.
        chip: "rounded-lg px-2.5 py-1 text-[13px] coarse:min-h-[44px]",
        // info's calls to action and the buttons on the home cards.
        lg: "rounded-xl px-4 py-2.5 text-[14px] font-medium coarse:min-h-[44px]",
        // The soft capsule: a page header's action, a card's sign-in.
        capsule: "h-9 rounded-full px-4 text-[14px] coarse:h-11 coarse:px-5",
        // The one large call to action on a page (Today's Continue reading): 48px
        // tall, so already a touch target on every pointer.
        pill: "h-12 rounded-full px-6 text-[15px]",
        // The capsule that stands beside a `float` key (the Update pill): as
        // tall as the key's visible circle on every pointer, with the 44px
        // target grown around it rather than out of it.
        "float-capsule": `relative h-9 rounded-full px-3.5 text-[13px] ${HIT_44}`,
        // A chip in a row of choices, as a capsule.
        "chip-capsule": "h-8 rounded-full px-3.5 text-[13px] coarse:h-11 coarse:px-4",
        // A footnote row in a transcript (the aside receipt): packed tight
        // enough that a run of them reads as one block, and set in the
        // transcript's own scale so it stays smaller than the prose above it
        // whatever the reader has that turned up to.
        footnote:
          "rounded-md px-1 py-[calc(0.1875rem*var(--chat-scale,1))] text-[calc(0.8125rem*var(--chat-scale,1))] leading-snug coarse:min-h-[44px]",
        icon: "h-8 w-8 rounded-md coarse:h-11 coarse:w-11",
        // Phone-shell icon controls keep their geometry when forced with ?shell=phone.
        "icon-touch": "h-11 w-11 rounded-md",
        "icon-sm": "h-6 w-6 rounded-md coarse:h-11 coarse:w-11",
        "icon-lg": "h-9 w-9 rounded-lg coarse:h-11 coarse:w-11",
        tab: "h-11 rounded-md px-2 coarse:min-w-[44px]",
        // The chat composer's round Send and Stop, at the big pill's size and
        // at the corner bubble's. Here rather than at the call site so the two
        // of them cannot drift apart or lose the touch target.
        composer: "h-9 w-9 rounded-full coarse:h-11 coarse:w-11",
        "composer-sm": "h-6 w-6 rounded-full coarse:h-11 coarse:w-11",
        // A round control floating over a transcript: the jump to its newest
        // message.
        float: "h-9 w-9 rounded-full coarse:h-11 coarse:w-11",
        // The waveform and End button beside the door's composer: the 44px
        // circle at every pointer, the field beside it being that tall.
        voice: "h-11 w-11 rounded-full",
        // A small round control hung on a corner of the companion's body (the hang-up).
        // Its 44px target is a centred pseudo-element that grows outward.
        badge: `relative h-8 w-8 rounded-full ${HIT_44}`,
        link: `relative p-0 coarse:px-2 coarse:py-1.5 ${HIT_44}`,
      },
    },
    compoundVariants: [
      {
        variant: "ghost",
        size: ["composer", "composer-sm", "float", "badge"],
        class: "can-hover:hover:bg-foreground/5",
      },
      {
        variant: "ghost",
        size: "float",
        // A popover surface painted by ::before sits over the button's own
        // background. Tint that surface so the hover also reaches its centre.
        class: [
          "[&[class~='before:bg-popover']]:motion-safe:before:[transition:background-color_var(--d-fast)_ease]",
          "[&[class~='before:bg-popover']]:can-hover:hover:bg-transparent",
          "[&[class~='before:bg-popover']]:can-hover:hover:before:bg-[color-mix(in_srgb,var(--muted)_65%,var(--popover))]",
        ],
      },
    ],
    defaultVariants: { variant: "default", size: "default" },
  },
);

// Under `asChild` the ref goes to Slot, which merges it with whatever ref the
// replaced child already carries, so it still lands on that child's DOM node.
const Button = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<"button"> &
    VariantProps<typeof buttonVariants> & { asChild?: boolean }
>(function Button({
  className, variant, size, asChild = false,
  onPointerDown, onPointerUp, onPointerCancel, onLostPointerCapture, ...props
}, ref) {
  const Comp = asChild ? Slot : "button";
  // Touch can deliver pointer events without entering :active (pitfall 813).
  const clearTouchPress = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "touch" && event.isPrimary) {
      event.currentTarget.removeAttribute("data-touch-pressed");
    }
  };
  return (
    <Comp
      ref={ref}
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        if (event.pointerType === "touch" && event.isPrimary && !event.defaultPrevented) {
          event.currentTarget.setAttribute("data-touch-pressed", "");
        }
      }}
      onPointerUp={(event) => {
        clearTouchPress(event);
        onPointerUp?.(event);
      }}
      onPointerCancel={(event) => {
        clearTouchPress(event);
        onPointerCancel?.(event);
      }}
      onLostPointerCapture={(event) => {
        clearTouchPress(event);
        onLostPointerCapture?.(event);
      }}
      {...props}
    />
  );
});

export { Button, buttonVariants };
