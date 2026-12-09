// Settings where there is no shell to put the page in: the phone, whose stack
// pushes it over the screen it came from, and the reader, which has a top bar
// instead of a sidebar (docs/51). Same body as the page, in a full-screen
// dialog with a title bar and a Done. On the phone (`backInRow`) there is no
// Done: the way out is the back key in the left slot of Lumen's row
// (companion/phone-row.ts), where home holds the gear, and the heading is plain
// page content under that row.
//
// The shell mounts and unmounts it, so `open` is constant and onOpenChange only
// ever reports the close Radix decides on — Escape. What the dialog buys is the
// focus trap, an aria-hidden screen behind, and that Escape.
//
// The page inside is the same scaffold the Settings page wears
// (base/PageScaffold.tsx): the title and the sub-nav stand still, the panel
// scrolls. The scaffold fills the dialog, so DialogFullScreenContent's own
// scroller never has anything to scroll (docs/pitfall/88 — there is no scroll
// lock to fight over either).

import { useT } from "../../i18n";
import type { ReactNode } from "react";
import { cn } from "./lib/utils";
import { SettingsPage, type SettingsBodyProps } from "./SettingsView";
import { Button } from "./ui/button";
import { Dialog, DialogFullScreenContent, DialogTitle } from "./ui/dialog";
import { OVERLAY_Z } from "./ui/overlay";
import PhoneBackButton from "./common/PhoneBackButton";
import { PHONE_KEY_EDGE_PX, PHONE_KEY_TOP_PX, PHONE_ROW_PX } from "./companion/phone-row";

export default function SettingsDialog({
  onClose,
  lumen,
  lumenShown,
  lumenChatOpen,
  backInRow,
  ...body
}: SettingsBodyProps & {
  onClose: () => void;
  lumen?: ReactNode;
  lumenShown?: boolean;
  lumenChatOpen?: boolean;
  /** The phone: the back key stands in Lumen's row instead of a Done beside the heading. */
  backInRow?: boolean;
}) {
  const t = useT();
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogFullScreenContent aria-describedby={undefined} data-lumen-settings={lumen ? "" : undefined}>
        {/* The page is fixed, so the shell's safe-area padding does not reach
            it and the title would sit under the notch (docs/pitfall/74): the
            scaffold starts below the inset, and below Lumen's row where he
            stands over it. The gutters are safe-area aware already. */}
        <div className="contents" ref={(column) => { if (column) column.inert = !!lumenChatOpen; }}>
          <SettingsPage
            {...body}
            className={cn(!backInRow && (lumenShown ? "pt-safe-16" : "pt-safe-2"))}
            style={backInRow ? { paddingTop: `calc(env(safe-area-inset-top) + ${PHONE_ROW_PX}px)` } : undefined}
            renderTitle={({ className, children }) => (
              // The classes go on DialogTitle, not on the <h1>: asChild merges
              // the two className strings by concatenating them, so a class
              // written on the child does not displace the default it
              // contradicts — it only races it in the stylesheet.
              <DialogTitle asChild className={className}>
                <h1>{children}</h1>
              </DialogTitle>
            )}
            actions={
              backInRow ? undefined : (
                <Button type="button" variant="secondary" size="sm" className="rounded-full px-3.5 font-medium" onClick={onClose}>
                  {t("settings.done")}
                </Button>
              )
            }
          />
        </div>
        {lumen}
        {/* After Lumen, so it stands on his call card as the shelf's back key
            does. While his conversation is up its own close key holds the slot. */}
        {backInRow && !lumenChatOpen && (
          <div
            className={cn("fixed", OVERLAY_Z.floatingTop)}
            style={{
              top: `calc(env(safe-area-inset-top) + ${PHONE_KEY_TOP_PX}px)`,
              left: `calc(env(safe-area-inset-left) + ${PHONE_KEY_EDGE_PX}px)`,
            }}
          >
            <PhoneBackButton label={t("settings.back")} onClick={onClose} />
          </div>
        )}
      </DialogFullScreenContent>
    </Dialog>
  );
}
