// Shared surface recipe (docs/ui/1023-栅格与节奏.md): exported as a CVA class function rather
// than a wrapper component so callers (<button>, <div>, <li>) keep their own
// semantic element without extra DOM nesting. Floating/portalled containers
// continue to use OverlaySurface.

import { cva, type VariantProps } from "class-variance-authority";

export const surfaceVariants = cva("border transition-colors duration-fast ease-standard", {
  variants: {
    variant: {
      card: "rounded-2xl border-border-soft bg-card shadow-raised",
      tile: "rounded-xl border-border-soft bg-card shadow-raised",
      inset: "rounded-lg border-border-subtle bg-muted-faint",
      floating: "rounded-xl border-border bg-popover shadow-overlay",
    },
    interactive: {
      true: "cursor-pointer transition-[border-color,box-shadow] duration-fast ease-standard can-hover:hover:border-border can-hover:hover:shadow-raised-hover",
      false: "",
    },
  },
  defaultVariants: {
    variant: "card",
    interactive: false,
  },
});

export type SurfaceVariants = VariantProps<typeof surfaceVariants>;
