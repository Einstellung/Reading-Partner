// shadcn/ui Badge with the two pills this app actually draws, not shadcn's six.
// Non-interactive, so there is no touch target and no hover state here.
//
// `source` is a historical name: news no longer wears a pill anywhere (docs/51
// — the retired briefing put its source as text on the title's line), and what is left of
// the variant is the neutral pill the retell cards put a word in.
//
// forwardRef anyway: a pill is measured often enough, and React 18 drops a ref
// handed to a plain function component without a word (docs/pitfall/95).
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "@/ui/components/lib/utils";

// A plain inline box, not shadcn's inline-flex: the pills here hold one string,
// and an inline-flex would change how they sit on the line of a call site that
// is not itself a flex row.
const badgeVariants = cva("rounded-full px-2 py-0.5 text-[11px] font-medium", {
  variants: {
    variant: {
      // Where a piece of news came from.
      source: "bg-secondary text-secondary-foreground",
      // A briefing item outside the topics the user asked for.
      aside: "bg-status-warning-bg text-status-warning",
      // Semantic status tones (docs/ui/52-配色.md). Never filled green accent (docs/52).
      neutral: "bg-muted-soft text-muted-foreground",
      info: "bg-status-info-bg text-status-info",
      success: "bg-status-success-bg text-status-success",
      warning: "bg-status-warning-bg text-status-warning",
      danger: "bg-status-danger-bg text-status-danger",
    },
  },
  defaultVariants: { variant: "source" },
});

const Badge = React.forwardRef<
  HTMLSpanElement,
  React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>
>(function Badge({ className, variant, ...props }, ref) {
  return (
    <span
      ref={ref}
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
});

export { Badge, badgeVariants };
