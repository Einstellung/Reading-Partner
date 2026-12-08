// Toast stack for failure and status notices. Bottom-center, above the reader
// but below modal dialogs, styled as a Sonner-inspired theme-aware stacked deck
// that fans open on pointer hover or keyboard focus.

import { useCallback, useState } from "react";
import { useT } from "../../../i18n";
import { IconClose } from "../base/icons";
import { cn } from "../lib/utils";
import { addToast, DISMISS_MS, removeToast, type ToastItem, type ToastKind } from "./toast-list";
import { Toast as ToastBox, ToastClose, ToastDescription, ToastProvider, ToastViewport } from "../ui/toast";

export type { ToastItem, ToastKind };

const DOT_TONE: Record<ToastKind, string> = {
  info: "bg-status-info",
  warn: "bg-status-warning",
  error: "bg-status-danger",
};

// App owns the list via this hook; Toast below only renders it.
export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((cur) => removeToast(cur, id));
  }, []);

  const push = useCallback((kind: ToastKind, message: string) => {
    setToasts((cur) => addToast(cur, { id: crypto.randomUUID(), kind, message }));
  }, []);

  return { toasts, push, dismiss };
}

function stackClass(depth: number, expanded: boolean): string {
  if (expanded || depth === 0) return "relative z-10 origin-bottom scale-100 opacity-100";
  if (depth === 1) return "relative z-2 origin-bottom -mb-9 scale-95 opacity-85";
  return "relative z-1 origin-bottom -mb-9 scale-90 opacity-70";
}

export default function Toast({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss(id: string): void }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);

  return (
    <ToastProvider duration={DISMISS_MS} swipeDirection="right">
      <ToastViewport
        onPointerEnter={() => setExpanded(true)}
        onPointerLeave={() => setExpanded(false)}
        onFocus={() => setExpanded(true)}
        onBlur={() => setExpanded(false)}
      >
        {toasts.map((toast, i) => {
          const depth = toasts.length - 1 - i;
          return (
            <ToastBox
              key={toast.id}
              kind={toast.kind}
              open
              className={cn(stackClass(depth, expanded))}
              onOpenChange={(open) => {
                if (!open) onDismiss(toast.id);
              }}
            >
              <span
                aria-hidden="true"
                className={cn("h-2 w-2 shrink-0 rounded-full", DOT_TONE[toast.kind])}
              />
              <ToastDescription>{toast.message}</ToastDescription>
              <ToastClose aria-label={t("shell.action.dismiss")}>
                <IconClose size={12} />
              </ToastClose>
            </ToastBox>
          );
        })}
      </ToastViewport>
    </ToastProvider>
  );
}
