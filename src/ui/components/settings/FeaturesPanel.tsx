// Settings, second tab: what the app does with a book once a provider is
// connected. Grouped by where the switch is felt — everywhere, in the reader,
// on this computer — in inset-grouped rows with iOS switches.

import { hasAutostart } from "../../../platform/app/autostart";
import type { DeviceSettings } from "../../../platform/app/device";
import { currentPlatform } from "../../../platform/app/platform";
import { AI_LANGUAGE_OPTIONS, type AiLanguage, type Settings } from "../../../platform/app/settings";
import { experimentsFor } from "../../../platform/experiments/registry";
import { useT } from "../../../i18n";
import { setAppTheme, useAppTheme } from "../base/usePaperTint";
import type { AppTheme } from "../base/paper-tint";
import CompanionNameField from "./CompanionNameField";
import ExperimentsPanel from "./ExperimentsPanel";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import AutostartCard from "./AutostartCard";
import { CARD_ROW_INLINE, ROW_HINT, ROW_TITLE } from "./cardStyles";
import { ChoiceField } from "./ChoiceField";
import { SETTINGS_PANEL, SettingsSection } from "./SettingsSection";

export default function FeaturesPanel({
  settings,
  onSettingsChange,
  device,
  onDeviceChange,
}: {
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
  device: DeviceSettings | null;
  onDeviceChange: (next: DeviceSettings) => void;
}) {
  // Neither settings.json nor device.json: the theme is kept in localStorage and
  // says why in ui/components/base/paper-tint.ts. It is drawn here anyway,
  // beside the other switches that belong to this machine.
  const appTheme = useAppTheme();
  const t = useT();
  const hasExperiments = experimentsFor(currentPlatform()).length > 0;
  // The languages are named in themselves, as a language picker does; only
  // "auto" is a sentence and needs translating.
  const languageChoices = AI_LANGUAGE_OPTIONS.map((o) => ({
    value: o.value,
    label: o.value === "auto" ? t("settings.features.languageAuto") : o.label,
  }));

  return (
    <div className={SETTINGS_PANEL}>
      <SettingsSection title={t("settings.features.general")} grouped>
        <ChoiceField
          layout="row"
          label={t("settings.features.language")}
          hint={t("settings.features.languageHint")}
          value={settings.aiLanguage}
          choices={languageChoices}
          onChange={(v) => onSettingsChange({ ...settings, aiLanguage: v as AiLanguage })}
        />

        <div className={CARD_ROW_INLINE}>
          <div className="min-w-0 flex-1 space-y-0.5">
            <span className={ROW_TITLE}>{t("settings.features.theme")}</span>
            <p className={ROW_HINT}>{t("settings.features.themeHint")}</p>
          </div>
          <ToggleGroup
            type="single"
            value={appTheme}
            aria-label={t("settings.features.theme")}
            className="shrink-0 self-start rounded-xl sm:self-center"
            onValueChange={(v) => {
              if (v === "default" || v === "paper" || v === "dark") setAppTheme(v as AppTheme);
            }}
          >
            <ToggleGroupItem value="default" className="rounded-lg">
              {t("settings.features.themeDefault")}
            </ToggleGroupItem>
            <ToggleGroupItem value="paper" className="rounded-lg">
              {t("settings.features.themePaper")}
            </ToggleGroupItem>
            <ToggleGroupItem value="dark" className="rounded-lg">
              {t("settings.features.themeDark")}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </SettingsSection>

      <SettingsSection title={t("settings.features.reading")} grouped>
        <CompanionNameField settings={settings} onSettingsChange={onSettingsChange} flat />
      </SettingsSection>

      {hasExperiments && (
        <SettingsSection title={t("settings.tab.experiments")}>
          <ExperimentsPanel />
        </SettingsSection>
      )}

      {/* Nothing here syncs, and none of it exists on a phone. */}
      {device && hasAutostart() && (
        <SettingsSection title={t("settings.features.thisComputer")} grouped>
          <AutostartCard device={device} onDeviceChange={onDeviceChange} flat />
        </SettingsSection>
      )}
    </div>
  );
}
