// The class merger every shadcn component is generated against. Later classes
// win over earlier ones of the same kind, so a call site can override a variant
// with a plain className instead of a longer selector.
//
// tailwind-merge only knows Tailwind's own utilities. `transition-spring`
// (styles.css) sets the transition property list, so it is registered with the
// other `transition-*`: a call site's `transition-opacity` then replaces it
// instead of both landing and the emit order picking one.
//
// The type scale (`--text-*` in styles.css) is registered as font sizes for
// the same reason in the other direction: unregistered, `text-ui` reads as a
// colour, and a `text-muted-foreground` beside it is silently dropped.
//
// The named layout values (`--spacing-*` in styles.css, docs/ui/1023) are
// registered as spacing, so `min-h-row-compact` and a call site's `min-h-0`
// are one group and the later wins.
import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

export const TYPE_SCALE = ["meta", "caption", "ui", "body", "headline", "title", "display"] as const;
export const LAYOUT_SPACING = [
  "row-compact",
  "row",
  "row-comfortable",
  "rows",
  "stack",
  "section",
  "page-nav",
  "page-nav-room",
] as const;

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: [...LAYOUT_SPACING],
    },
    classGroups: {
      transition: [{ transition: ["spring"] }],
      "font-size": [{ text: [...TYPE_SCALE] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
