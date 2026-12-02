// The header's Settings entry. Carries a dot when something in Settings needs
// looking at — today only a sync that is not running (platform/sync/health).
// The same idea as the reader sidebar's background-work dot: state rides on the
// affordance that leads to it, instead of a banner that has to be dismissed.

import { useT } from "../../../i18n";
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
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round">
          <path d="M10 3.5h4l.6 2.2a7 7 0 0 1 1.8 1l2.2-.6 2 3.4-1.6 1.7a7 7 0 0 1 0 2l1.6 1.7-2 3.4-2.2-.6a7 7 0 0 1-1.8 1l-.6 2.2h-4l-.6-2.2a7 7 0 0 1-1.8-1l-2.2.6-2-3.4L5 13.2a7 7 0 0 1 0-2L3.4 9.5l2-3.4 2.2.6a7 7 0 0 1 1.8-1z" />
          <circle cx="12" cy="12.2" r="2.6" />
        </svg>
        {alert && (
          <span className="absolute top-0.5 right-0.5 size-2 rounded-full bg-[#b45309] ring-2 ring-card" />
        )}
      </span>
    </Button>
  );
}
