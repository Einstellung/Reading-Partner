// The header's Settings entry. Carries a dot when something in Settings needs
// looking at — today only a sync that is not running (platform/sync/health).
// The same idea as the reader sidebar's background-work dot: state rides on the
// affordance that leads to it, instead of a banner that has to be dismissed.

import { useT } from "../../../i18n";
import { BAR_CONTROL, BAR_DOT, BAR_GROUP_TOUCH, BAR_ICON } from "../base/chrome";
import { IconGear } from "../base/icons";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";

export default function SettingsButton({
  alert,
  onClick,
}: {
  alert: boolean;
  onClick: () => void;
}) {
  const t = useT();
  return (
    <span className={BAR_GROUP_TOUCH}>
      <Button
        variant="ghost"
        size="icon-touch"
        className={BAR_CONTROL}
        title={alert ? t("shell.nav.settingsNeedsAttention") : t("shell.nav.settings")}
        aria-label={alert ? t("shell.nav.settingsNeedsAttention") : t("shell.nav.settings")}
        onClick={onClick}
      >
        <IconGear size={BAR_ICON} />
        {alert && <span className={cn(BAR_DOT, "bg-status-warning")} />}
      </Button>
    </span>
  );
}
