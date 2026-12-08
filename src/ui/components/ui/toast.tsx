// Radix Toast, styled as the hand-written stack it replaces. shadcn's own
// wrapper is Sonner now, which brings its own store, its own injected stylesheet
// and its own stacking geometry; the markup here is the app's, so the box, the
// stack and the 44px close target are the ones that were already shipping
// (docs/30).
//
// What Radix adds: the countdown (paused while the pointer is over the stack and
// while the window is not focused), a live region announcement, swipe to
// dismiss, and F8 to move focus into the stack.

//
// Every wrapper here is a forwardRef: React 18 drops a ref given to a plain
// function component and warns only in a development build (docs/pitfall/95).

import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { Toast as ToastPrimitive } from "radix-ui";

import { cn } from "@/ui/components/lib/utils";
import { OVERLAY_SAFE, OVERLAY_Z } from "@/ui/components/ui/overlay";

const ToastProvider = ToastPrimitive.Provider;

// The viewport is an <ol> rendered where it is mounted rather than portalled,
// but it is `fixed` and so is outside the shell's padding all the same — the
// safe area comes from the shared recipe (docs/pitfall/74).
const ToastViewport = React.forwardRef<
  React.ElementRef<typeof ToastPrimitive.Viewport>,
  React.ComponentProps<typeof ToastPrimitive.Viewport>
>(function ToastViewport({ className, ...props }, ref) {
  return (
    <ToastPrimitive.Viewport
      ref={ref}
      data-slot="toast-viewport"
      className={cn(
        "pointer-events-none fixed left-1/2 flex w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 flex-col items-center gap-2 pb-16 sm:pb-0",
        OVERLAY_Z.toast,
        OVERLAY_SAFE.bottom,
        className,
      )}
      {...props}
    />
  );
});

// The stack fans out (common/Toast.tsx moves each card's `scale` and margin) and
// a released swipe goes back (`translate`) on the same spring the card arrives
// on; a swipe in progress follows the finger with no transition at all.
const toastVariants = cva(
  "pointer-events-auto flex w-full max-w-[420px] items-center gap-2.5 rounded-2xl border bg-card px-3.5 py-2.5 text-sm text-foreground shadow-overlay transition-[translate,scale,opacity,margin] duration-spring ease-spring motion-reduce:transition-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-4 data-[state=open]:zoom-in-96 data-[state=open]:overlay-enter-spring data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-right-full data-[state=closed]:overlay-exit motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none data-[swipe=cancel]:translate-x-0 data-[swipe=end]:translate-x-[var(--radix-toast-swipe-end-x)] data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=move]:transition-none",
  {
    variants: {
      kind: {
        info: "border-border-soft",
        warn: "border-status-warning-border",
        error: "border-status-danger-border",
      },
    },
    defaultVariants: { kind: "warn" },
  },
);

const Toast = React.forwardRef<
  React.ElementRef<typeof ToastPrimitive.Root>,
  React.ComponentProps<typeof ToastPrimitive.Root> & VariantProps<typeof toastVariants>
>(function Toast({ className, kind, ...props }, ref) {
  return (
    <ToastPrimitive.Root
      ref={ref}
      data-slot="toast"
      className={cn(toastVariants({ kind }), className)}
      {...props}
    />
  );
});

const ToastDescription = React.forwardRef<
  React.ElementRef<typeof ToastPrimitive.Description>,
  React.ComponentProps<typeof ToastPrimitive.Description>
>(function ToastDescription({ className, ...props }, ref) {
  return (
    <ToastPrimitive.Description
      ref={ref}
      data-slot="toast-description"
      className={cn("flex-1", className)}
      {...props}
    />
  );
});

// The touch target is the button's own box, not a pseudo-element: there is room
// beside the message for a 44px square.
const ToastClose = React.forwardRef<
  React.ElementRef<typeof ToastPrimitive.Close>,
  React.ComponentProps<typeof ToastPrimitive.Close>
>(function ToastClose({ className, ...props }, ref) {
  return (
    <ToastPrimitive.Close
      ref={ref}
      data-slot="toast-close"
      className={cn(
        "flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground opacity-60 transition-opacity duration-fast ease-standard motion-reduce:transition-none can-hover:hover:opacity-100 coarse:h-11 coarse:w-11",
        className,
      )}
      {...props}
    />
  );
});

export { Toast, ToastClose, ToastDescription, ToastProvider, ToastViewport };
