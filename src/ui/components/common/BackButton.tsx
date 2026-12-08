// The one way back to the previous page, everywhere (docs/ui/v3-体验重构.md):
// a chevron and the name of where it goes. Never "Back", "Done" or "Close" —
// those name the act, not the place, and the reader has to guess where they
// land. Closing something that floats over the page is a different act and a
// different control (×); this is only for leaving a page for the one under it.
//
// Two forms:
// - "bar": in a page's top bar, a ghost key. `compact` drops the name below sm,
//   where the bar's width belongs to the title; the name stays the key's
//   accessible label either way.
// - "inline": at the head of a page's content, a quiet text link.
import * as React from "react";

import { useT } from "../../../i18n";
import { IconChevronLeft } from "../base/icons";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";

export const BackButton = React.forwardRef<
  HTMLButtonElement,
  {
    // The destination's name, as the reader knows it ("Today", the lesson's title).
    to: string;
    onBack: () => void;
    form?: "bar" | "inline";
    compact?: boolean;
    className?: string;
  }
>(function BackButton({ to, onBack, form = "bar", compact = false, className }, ref) {
  const t = useT();
  const label = t("shell.nav.backTo", { place: to });
  if (form === "inline") {
    return (
      <Button
        ref={ref}
        variant="link"
        size="link"
        data-slot="back"
        className={cn("-ml-1 gap-0.5 text-ui text-muted-foreground can-hover:hover:text-foreground", className)}
        aria-label={label}
        onClick={onBack}
      >
        <IconChevronLeft size={16} />
        <span className="truncate">{to}</span>
      </Button>
    );
  }
  return (
    <Button
      ref={ref}
      variant="ghost"
      size="icon"
      data-slot="back"
      className={cn(
        "w-auto min-w-8 gap-0.5 px-0 text-muted-foreground coarse:w-auto coarse:min-w-11 can-hover:hover:text-foreground",
        compact ? "sm:pr-3 sm:pl-1.5" : "pr-3 pl-1.5",
        className,
      )}
      title={label}
      aria-label={label}
      onClick={onBack}
    >
      <IconChevronLeft size={18} />
      <span className={cn("max-w-[12rem] truncate text-ui font-medium", compact && "hidden sm:inline")}>{to}</span>
    </Button>
  );
});
