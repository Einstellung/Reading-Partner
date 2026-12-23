import { useEffect, useState } from "react";

import {
  getModels,
  listProviders,
  modelChoiceLabel,
  nextDefaultsForActive,
  openaiLogin,
  openaiLoginDeviceCode,
  openaiLoginManualStart,
  openaiLoginWithManualCode,
  openaiLogout,
  type ModelChoice,
  type ProviderId,
  type ProviderInfo,
} from "../../../ai";
import { useT } from "../../../i18n";
import { appEmailSignInAvailable } from "../../../platform/account";
import { type Settings, type ThinkingSetting } from "../../../platform/app/settings";
import { CARD_ROW, ROW_HINT } from "./cardStyles";
import { useAppleSignInAvailable } from "../common/useAppleSignInAvailable";
import { ChoiceField } from "./ChoiceField";
import KeyCard from "./KeyCard";
import { LumenAccountCard } from "./LumenAccountCard";
import OAuthCard from "./OAuthCard";
import { SETTINGS_PANEL, SettingsSection } from "./SettingsSection";
import SyncCard from "./SyncCard";

const SAME_AS_CHAT = "same-as-chat";
// The voice call model dropdown's "unset" row: the provider's fast model
// (soul/voice/front/model.ts FRONT_FAST_MODEL).
const AUTO_FAST = "auto-fast";

const THINKING_OPTIONS: ThinkingSetting[] = ["off", "low", "medium", "high"];
const VOICE_FRONT_THINKING_OPTIONS: ThinkingSetting[] = ["off", "low"];

export default function AccountPanel({
  settings,
  onSettingsChange,
}: {
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
}) {
  const t = useT();
  const appleAvailable = useAppleSignInAvailable();
  const emailAvailable = appEmailSignInAvailable();
  const showLumenAccount = appleAvailable || emailAvailable;
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const refresh = () => {
    listProviders().then(setProviders).catch(() => {});
  };
  useEffect(refresh, []);

  const activate = (id: ProviderId) => {
    refresh();
    onSettingsChange({
      ...settings,
      ...nextDefaultsForActive(settings.defaultProviderId, settings.defaultModelId, id),
      everydayModelId: settings.defaultProviderId === id ? settings.everydayModelId : null,
    });
  };

  const models: ModelChoice[] = settings.defaultProviderId
    ? getModels(settings.defaultProviderId as ProviderId)
    : [];

  const connectedProviders = providers.filter((p) => p.configured);

  return (
    <div className={SETTINGS_PANEL}>
      <SettingsSection title={t("settings.account.providers")} grouped>
        <OAuthCard
          flat
          name="OpenAI (ChatGPT)"
          signInLabel={t("settings.account.signInWith", { name: "ChatGPT" })}
          provider={providers.find((p) => p.id === "openai")}
          login={openaiLogin}
          loginWithManualCode={openaiLoginWithManualCode}
          logout={openaiLogout}
          runDeviceCode={openaiLoginDeviceCode}
          manualStart={openaiLoginManualStart}
          onChanged={refresh}
          onActivated={() => activate("openai")}
        />
        <KeyCard flat providers={providers} onActivated={activate} />
      </SettingsSection>

      <SettingsSection title={t("settings.account.defaultConversation")} grouped>
        {connectedProviders.length === 0 ? (
          <div className={CARD_ROW}>
            <p className="m-0 text-sm text-faint-foreground">{t("settings.account.connectFirst")}</p>
          </div>
        ) : (
          <>
            <ChoiceField
              layout="row"
              label={t("settings.account.provider")}
              placeholder={t("settings.account.select")}
              value={settings.defaultProviderId ?? undefined}
              choices={connectedProviders.map((p) => ({ value: p.id, label: p.name }))}
              onChange={(defaultProviderId) =>
                onSettingsChange({
                  ...settings,
                  defaultProviderId,
                  defaultModelId: null,
                  everydayModelId: null,
                })
              }
            />
            <ChoiceField
              layout="row"
              label={t("settings.account.model")}
              placeholder={t("settings.account.select")}
              value={settings.defaultModelId ?? undefined}
              disabled={!settings.defaultProviderId || models.length === 0}
              choices={models.map((m) => ({ value: m.id, label: modelChoiceLabel(m) }))}
              onChange={(defaultModelId) => onSettingsChange({ ...settings, defaultModelId })}
            />
            <div className="bg-muted-faint/40 px-5 py-3">
              <p className={ROW_HINT}>{t("settings.account.contextHint")}</p>
            </div>
          </>
        )}
      </SettingsSection>

      {connectedProviders.length > 0 && (
        <SettingsSection title={t("settings.account.everydayModel")} grouped>
          <ChoiceField
            layout="row"
            label={t("settings.account.model")}
            hint={t("settings.account.everydayHint")}
            value={settings.everydayModelId ?? SAME_AS_CHAT}
            disabled={!settings.defaultProviderId || models.length === 0}
            choices={[
              { value: SAME_AS_CHAT, label: t("settings.account.sameAsChat") },
              ...models.map((m) => ({ value: m.id, label: modelChoiceLabel(m) })),
            ]}
            onChange={(v) =>
              onSettingsChange({
                ...settings,
                everydayModelId: v === SAME_AS_CHAT ? null : v,
              })
            }
          />
        </SettingsSection>
      )}

      {connectedProviders.length > 0 && (
        <SettingsSection title={t("settings.account.voiceFront")} grouped>
          <ChoiceField
            layout="row"
            label={t("settings.account.model")}
            value={settings.voiceFrontModelId ?? AUTO_FAST}
            disabled={!settings.defaultProviderId || models.length === 0}
            choices={[
              { value: AUTO_FAST, label: t("settings.account.voiceFrontAuto") },
              ...models.map((m) => ({ value: m.id, label: modelChoiceLabel(m) })),
            ]}
            onChange={(v) =>
              onSettingsChange({
                ...settings,
                voiceFrontModelId: v === AUTO_FAST ? null : v,
              })
            }
          />
          <ThinkingField
            layout="row"
            label={t("settings.account.thinking")}
            value={settings.voiceFrontThinking}
            options={VOICE_FRONT_THINKING_OPTIONS}
            onChange={(v) =>
              onSettingsChange({ ...settings, voiceFrontThinking: v === "low" ? "low" : "off" })
            }
          />
          <div className="bg-muted-faint/40 px-5 py-3">
            <p className={ROW_HINT}>{t("settings.account.voiceFrontHint")}</p>
          </div>
        </SettingsSection>
      )}

      <SettingsSection title={t("settings.account.thinking")} grouped>
        <ThinkingField
          layout="row"
          label={t("settings.account.chat")}
          value={settings.chatThinking}
          onChange={(chatThinking) => onSettingsChange({ ...settings, chatThinking })}
        />
        <ThinkingField
          layout="row"
          label={t("settings.account.lessonPrep")}
          value={settings.prepThinking}
          onChange={(prepThinking) => onSettingsChange({ ...settings, prepThinking })}
        />
        <div className="bg-muted-faint/40 px-5 py-3">
          <p className={ROW_HINT}>{t("settings.account.thinkingHint")}</p>
        </div>
      </SettingsSection>

      <SettingsSection title={t("settings.account.sync")} grouped>
        {showLumenAccount && (
          <LumenAccountCard flat appleAvailable={appleAvailable} emailAvailable={emailAvailable} />
        )}
        <SyncCard flat separateDrive={showLumenAccount} />
      </SettingsSection>
    </div>
  );
}

function ThinkingField({
  label,
  hint,
  layout = "grid",
  value,
  options = THINKING_OPTIONS,
  onChange,
}: {
  label: string;
  hint?: string;
  layout?: "grid" | "row";
  value: ThinkingSetting;
  options?: ThinkingSetting[];
  onChange: (v: ThinkingSetting) => void;
}) {
  const t = useT();
  return (
    <ChoiceField
      layout={layout}
      label={label}
      hint={hint}
      value={value}
      choices={options.map((v) => ({ value: v, label: t(`settings.thinking.${v}`) }))}
      onChange={(v) => onChange(v as ThinkingSetting)}
    />
  );
}
