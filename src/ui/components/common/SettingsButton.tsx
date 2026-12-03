// The header's Settings entry. Carries a dot when something in Settings needs
// looking at — today only a sync that is not running (platform/sync/health).
// The same idea as the reader sidebar's background-work dot: state rides on the
// affordance that leads to it, instead of a banner that has to be dismissed.

import { useT } from "../../../i18n";
import { IconGear } from "../base/icons";
import { Button } from "../ui/button";
import { PHONE_CHROME_ICON } from "./phone-chrome";

export default function SettingsButton({
  alert,
  onClick,
}: {
  alert: boolean;
  onClick: () => void;
}) {
  const t = useT();
  return (
    <Button
      variant="link"
      size="icon-touch"
      className="group flex-none rounded-full text-muted-foreground"
      title={alert ? t("shell.nav.settingsNeedsAttention") : t("shell.nav.settings")}
      aria-label={alert ? t("shell.nav.settingsNeedsAttention") : t("shell.nav.settings")}
      onClick={onClick}
    >
      <span className={`${PHONE_CHROME_ICON} relative`} aria-hidden>
        <IconGear size={18} />
        {alert && (
          <span className="absolute top-0.5 right-0.5 size-2 rounded-full bg-[#b45309] ring-2 ring-card" />
        )}
      </span>
    </Button>
  );
}
