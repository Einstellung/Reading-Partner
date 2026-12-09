import * as React from "react";
import { cn } from "@/ui/components/lib/utils";

interface EmptyStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  icon?: React.ReactNode;
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}

const EmptyState = React.forwardRef<HTMLDivElement, EmptyStateProps>(function EmptyState(
  { icon, title, description, action, className, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      data-slot="empty-state"
      className={cn(
        "animate-float-in flex flex-col items-center justify-center gap-2 px-6 py-10 text-center motion-reduce:animate-none",
        className,
      )}
      {...props}
    >
      {icon && <div className="mb-1 text-faint-foreground">{icon}</div>}
      {title && (
        <div className="text-balance font-display text-[17px] font-medium leading-snug tracking-[-0.01em] text-foreground">
          {title}
        </div>
      )}
      {description && (
        <p className="m-0 max-w-sm text-balance text-[13.5px] leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
});

export { EmptyState };
