// Segmented single/multi-select control built on Radix ToggleGroup
// (docs/ui/30-shadcn迁移.md). Keeps 44px touch targets on coarse pointers and gates hover
// highlights behind `can-hover:`.

import * as React from "react";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";

import { cn } from "@/ui/components/lib/utils";

const ToggleGroup = React.forwardRef<
  React.ElementRef<typeof ToggleGroupPrimitive.Root>,
  React.ComponentProps<typeof ToggleGroupPrimitive.Root>
>(function ToggleGroup({ className, ...props }, ref) {
  return (
    <ToggleGroupPrimitive.Root
      ref={ref}
      data-slot="toggle-group"
      className={cn(
        "inline-flex items-center gap-1 rounded-lg border border-border-soft bg-muted p-[3px] text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
});

const ToggleGroupItem = React.forwardRef<
  React.ElementRef<typeof ToggleGroupPrimitive.Item>,
  React.ComponentProps<typeof ToggleGroupPrimitive.Item>
>(function ToggleGroupItem({ className, ...props }, ref) {
  return (
    <ToggleGroupPrimitive.Item
      ref={ref}
      data-slot="toggle-group-item"
      className={cn(
        "inline-flex min-h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-transparent px-3 py-1 text-ui font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-fast ease-standard enabled:active:scale-[0.97] enabled:active:opacity-85 motion-reduce:transition-none motion-reduce:enabled:active:scale-100 coarse:min-h-[44px] can-hover:hover:text-foreground disabled:cursor-default disabled:opacity-40 data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-raised",
        className,
      )}
      {...props}
    />
  );
});

export { ToggleGroup, ToggleGroupItem };
