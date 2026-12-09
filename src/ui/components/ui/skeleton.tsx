import * as React from "react";
import { cn } from "@/ui/components/lib/utils";

const Skeleton = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  function Skeleton({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        data-slot="skeleton"
        aria-hidden="true"
        className={cn("animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)}
        {...props}
      />
    );
  },
);

export { Skeleton };
