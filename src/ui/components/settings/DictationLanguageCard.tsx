import {
  DICTATION_LOCALE_OPTIONS,
  type DictationLocale,
  type Settings,
} from "../../../platform/app/settings";
import { useT } from "../../../i18n";
import { CARD } from "./cardStyles";
import { ChoiceField, FieldGrid } from "./ChoiceField";

// Which language the device listens for during on-device dictation on iOS and
// macOS 26+ (docs/15, docs/1021).
//
// There is no "follow the device". docs/33 measured that cross-language decoding
// is total rather than degraded, and a reader with an en-US device speaking
// Chinese had Chinese transcribed as plausible English (docs/pitfall/164). A
// wrong answer here is confident, not obviously broken, so it is worth a
// setting.
export default function DictationLanguageCard({
  settings,
  onSettingsChange,
  flat = false,
}: {
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
  flat?: boolean;
}) {
  const t = useT();
  if (flat) {
    return (
      <ChoiceField
        layout="row"
        label={t("settings.optional.dictationLanguage")}
        hint={t("settings.optional.dictationHint")}
        value={settings.dictationLocale}
        choices={DICTATION_LOCALE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
        onChange={(v) =>
          onSettingsChange({ ...settings, dictationLocale: v as DictationLocale })
        }
      />
    );
  }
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
