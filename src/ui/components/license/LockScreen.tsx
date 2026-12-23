// The lock screen (docs/platform/1038): only a suspended account locks the
// whole app. Free-tier users keep reading their local book and see the
// dismissible UpgradeDialog instead.

import { useState } from "react";
import { useT } from "../../../i18n";
// The headless parts, not the index: that one binds the host, and these
// screens are rendered by tests without one. LicenseGate.tsx hands the live
// gate in.
import { lockActions, type LockReason } from "../../../platform/license/decide";
import type { ActionResult, LicenseGate } from "../../../platform/license/gate";
import { Button } from "../ui/button";
import { DeleteAccountButton } from "./DeleteAccountButton";
import { LicensePage } from "./LicensePage";
import { actionErrorKey, actionLabelKey, lockBodyKey, lockTitleKey } from "./license-text";

export function LockScreen({ reason, gate }: { reason: LockReason; gate: LicenseGate }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<ActionResult>): Promise<ActionResult> => {
    setBusy(true);
    setError(null);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      const key = actionErrorKey(result.error);
      if (key) setError(t(key));
    }
    return result;
  };

  return (
    <LicensePage title={t(lockTitleKey(reason))} body={t(lockBodyKey(reason))}>
      {lockActions(reason).map((action) => {
        switch (action) {
          case "sign-out":
            return (
              <Button
                key={action}
                size="lg"
                variant="subtle"
                disabled={busy}
                onClick={() => void run(gate.signOut)}
              >
                {t(actionLabelKey(action))}
              </Button>
            );
          case "delete-account":
            return (
              <DeleteAccountButton
                key={action}
                size="lg"
                busy={busy}
                onDelete={() => void run(gate.deleteAccount)}
              />
            );
        }
      })}
      {error && <p className="m-0 text-sm text-destructive">{error}</p>}
    </LicensePage>
  );
}
