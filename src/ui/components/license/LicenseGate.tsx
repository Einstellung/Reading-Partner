// The license gate's screens, mounted once by each shell (docs/platform/1038).
// Renders nothing while LICENSING_ENABLED is false: the gate is never started then.

import { useEffect, useSyncExternalStore } from "react";
import { appEmailSignInAvailable } from "../../../platform/account";
import { licenseGate } from "../../../platform/license";
import { isGoogleConfigured } from "../../../platform/sync";
import { useAppleSignInAvailable } from "../common/useAppleSignInAvailable";
import { LockScreen } from "./LockScreen";
import { SignInScreen } from "./SignInScreen";
import { UpgradeDialog } from "./UpgradeDialog";

export function LicenseGate() {
  const view = useSyncExternalStore(licenseGate.subscribe, licenseGate.get, licenseGate.get);
  const upgradeOpen = useSyncExternalStore(
    licenseGate.subscribe,
    licenseGate.upgradeOpen,
    licenseGate.upgradeOpen,
  );
  useEffect(() => licenseGate.start(), []);

  if (view.view === "welcome") return <AvailableSignInScreen />;
  if (view.view === "locked") return <LockScreen reason={view.reason} gate={licenseGate} />;
  if (upgradeOpen) return <AvailableUpgradeDialog userId={view.userId} />;
  return null;
}

function AvailableSignInScreen() {
  const appleAvailable = useAppleSignInAvailable();
  return (
    <SignInScreen
      gate={licenseGate}
      googleAvailable={isGoogleConfigured()}
      appleAvailable={appleAvailable}
      emailAvailable={appEmailSignInAvailable()}
    />
  );
}

function AvailableUpgradeDialog({ userId }: { userId: string | null }) {
  const appleAvailable = useAppleSignInAvailable();
  return (
    <UpgradeDialog
      gate={licenseGate}
      userId={userId}
      googleAvailable={isGoogleConfigured()}
      appleAvailable={appleAvailable}
      emailAvailable={appEmailSignInAvailable()}
    />
  );
}
