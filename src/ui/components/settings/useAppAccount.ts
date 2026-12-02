import { useEffect, useState } from "react";
import type { AppAccountIdentity } from "../../../platform/account";
import { currentAppAccount, observeAppAccount } from "../../../platform/sync";

export function useAppAccount(): AppAccountIdentity | null | undefined {
  const [account, setAccount] = useState<AppAccountIdentity | null>();
  useEffect(() => {
    let revision = 0;
    const refresh = () => {
      const latest = ++revision;
      void currentAppAccount().then((next) => {
        if (revision === latest) setAccount(next);
      });
    };
    const stop = observeAppAccount(refresh);
    refresh();
    return () => {
      revision++;
      stop();
    };
  }, []);
  return account;
}
