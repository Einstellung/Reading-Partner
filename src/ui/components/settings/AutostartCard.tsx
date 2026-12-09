// Start with the machine. A device setting (device.json), not synced.

import { setAutostart } from "../../../platform/app/autostart";
import type { DeviceSettings } from "../../../platform/app/device";
import { useT } from "../../../i18n";
import { Switch } from "../ui/switch";
import { CARD, ROW_HINT, ROW_TITLE } from "./cardStyles";

export default function AutostartCard({
  device,
  onDeviceChange,
  flat = false,
}: {
  device: DeviceSettings;
  onDeviceChange: (next: DeviceSettings) => void;
  flat?: boolean;
}) {
  const t = useT();
  const toggle = (next: boolean) => {
    onDeviceChange({ ...device, autostart: next });
    setAutostart(next).catch((e) => console.warn("failed to change autostart", e));
  };

  return (
    <div className={flat ? undefined : CARD}>
      <label
        className={
          flat
            ? "flex cursor-pointer flex-row-reverse items-center justify-between gap-4 px-5 py-4"
            : "flex cursor-pointer flex-row-reverse items-center justify-between gap-4"
        }
      >
        <Switch checked={device.autostart} onCheckedChange={(v) => toggle(v === true)} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <span className={ROW_TITLE}>{t("settings.features.autostart")}</span>
          <p className={ROW_HINT}>{t("settings.features.autostartHint")}</p>
        </div>
      </label>
    </div>
  );
}
