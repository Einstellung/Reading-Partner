import { useEffect, useState } from "react";
import { appAppleSignInAvailable } from "../../../platform/account";
import { APPLE_SIGN_IN_ENABLED } from "../../../platform/app/apple-sign-in";

export function useAppleSignInAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!APPLE_SIGN_IN_ENABLED) return;
    let active = true;
    void appAppleSignInAvailable().then((value) => { if (active) setAvailable(value); });
    return () => { active = false; };
  }, []);
  return available;
}
