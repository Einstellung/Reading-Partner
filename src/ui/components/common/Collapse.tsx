// Smooth zero-dependency CSS Grid disclosure container (0fr -> 1fr + opacity).
// Respects prefers-reduced-motion and supports lazy mounting on first open so
// collapsed panels avoid eager heavy renders while closing glides smoothly.

import { useEffect, useState, type ReactNode } from "react";
import { cn } from "../lib/utils";

export function Collapse({
  open,
  id,
  className,
  innerClassName,
  lazy = false,
  children,
}: {
  open: boolean;
  id?: string;
  className?: string;
  innerClassName?: string;
  lazy?: boolean;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  const shouldRender = !lazy || open || mounted;

  return (
    <div
      id={id}
      aria-hidden={!open || undefined}
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-base ease-standard motion-reduce:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "pointer-events-none grid-rows-[0fr] opacity-0",
        className,
      )}
    >
      <div className={cn("overflow-hidden", innerClassName)}>
        {shouldRender ? children : null}
      </div>
    </div>
  );
}
