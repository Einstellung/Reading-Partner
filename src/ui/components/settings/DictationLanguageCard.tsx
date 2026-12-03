import {
  DICTATION_LOCALE_OPTIONS,
  type DictationLocale,
  type Settings,
} from "../../../platform/app/settings";
import { useT } from "../../../i18n";
import { CARD } from "./cardStyles";
import { ChoiceField, FieldGrid } from "./ChoiceField";

// Which language the phone listens for when you hold the bar and talk (docs/15).
//
// There is no "follow the device". docs/33 measured that cross-language decoding
// is total rather than degraded, and the reader this was built for has an en-US
// phone and speaks Chinese to the AI: following the device gave eleven holds of
// Chinese transcribed as plausible English (docs/pitfall/164). A wrong answer
// here is confident, not obviously broken, so it is worth a setting.
export default function DictationLanguageCard({
  settings,
  onSettingsChange,
}: {
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
}) {
  const t = useT();
  return (
    <div className={CARD}>
      <FieldGrid>
        <ChoiceField
          label={t("settings.optional.dictationLanguage")}
          value={settings.dictationLocale}
          choices={DICTATION_LOCALE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          onChange={(v) =>
            onSettingsChange({ ...settings, dictationLocale: v as DictationLocale })
          }
        />
      </FieldGrid>
      <p className="m-0 text-xs text-faint-foreground">{t("settings.optional.dictationHint")}</p>
    </div>
  );
}
