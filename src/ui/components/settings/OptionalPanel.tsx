// Settings, third tab: optional keys and on-device model downloads. All of
// it is optional — the app works without any of it, one feature quieter each
// time. The Semantic Scholar and OpenAlex keys are ordinary settings and sync
// across devices; on-device voice settings/downloads stay local to the device.

import { useSyncExternalStore } from "react";
import { type Settings } from "../../../platform/app/settings";
import { useT } from "../../../i18n";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { CARD_ROW, ROW_HINT, ROW_TITLE } from "./cardStyles";
import { SETTINGS_PANEL, SettingsSection } from "./SettingsSection";
import DictationLanguageCard from "./DictationLanguageCard";
import OnDeviceVoiceCard from "./OnDeviceVoiceCard";
import { hasNativeSpeech, hasOnDeviceDictation } from "../../../platform/app/platform";
import { subscribeVoiceCapability } from "../../../platform/app/voice-capability";
import { isCallVoice } from "./on-device-voice";

export default function OptionalPanel({
  settings,
  onSettingsChange,
}: {
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
}) {
  const t = useT();
  const dictates = useSyncExternalStore(subscribeVoiceCapability, hasOnDeviceDictation, hasOnDeviceDictation);
  const speaks = useSyncExternalStore(subscribeVoiceCapability, hasNativeSpeech, hasNativeSpeech);
  return (
    <>
      <p className="mt-0 mb-6 px-1 text-[13px] leading-relaxed text-muted-foreground">
        {t("settings.optional.intro")}
      </p>

      <div className={SETTINGS_PANEL}>
        <SettingsSection title={t("settings.optional.lessonPrep")} grouped>
          <div className={CARD_ROW}>
            <Label layout="stack">
              <span className={ROW_TITLE}>{t("settings.optional.s2Key")}</span>
              <Input
                type="password"
                placeholder={t("settings.optional.s2Placeholder")}
                value={settings.semanticScholarApiKey ?? ""}
                onChange={(e) =>
                  onSettingsChange({
                    ...settings,
                    semanticScholarApiKey: e.target.value.trim() || null,
                  })
                }
              />
            </Label>
            <p className={ROW_HINT}>{t("settings.optional.s2Hint")}</p>
          </div>
          <div className={CARD_ROW}>
            <Label layout="stack">
              <span className={ROW_TITLE}>{t("settings.optional.openAlexKey")}</span>
              <Input
                type="password"
                placeholder={t("settings.optional.openAlexPlaceholder")}
                value={settings.openAlexApiKey ?? ""}
                onChange={(e) =>
                  onSettingsChange({
                    ...settings,
                    openAlexApiKey: e.target.value.trim() || null,
                  })
                }
              />
            </Label>
            <p className={ROW_HINT}>{t("settings.optional.openAlexHint")}</p>
          </div>
        </SettingsSection>

        {dictates && (
          <SettingsSection title={t("settings.optional.voiceInput")} grouped>
            <DictationLanguageCard flat settings={settings} onSettingsChange={onSettingsChange} />
          </SettingsSection>
        )}

        {/* Not under "Voice input": this is the other direction. Only a host
            that speaks (iOS, macOS 26+, Android) has it: the voice runs on the
            device and needs its weights downloaded once. Elsewhere nothing
            reads answers aloud, so there is nothing to set. */}
        {speaks && (
          <SettingsSection
            title={t(isCallVoice() ? "settings.optional.voiceCall" : "settings.optional.voiceOutput")}
            grouped
          >
            <OnDeviceVoiceCard flat />
          </SettingsSection>
        )}
      </div>
    </>
  );
}