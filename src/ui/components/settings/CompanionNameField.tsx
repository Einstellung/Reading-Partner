// The companion's name, a text field in Settings > Features.

import { useId } from "react";

import { useT } from "../../../i18n";
import { DEFAULT_COMPANION_NAME, COMPANION_NAME_CAP, type Settings } from "../../../platform/app/settings";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { CARD, CARD_ROW_INLINE, ROW_TITLE } from "./cardStyles";
import { companionNameInput, companionNameToStore } from "./companion-name-field";

export default function CompanionNameField({
  settings,
  onSettingsChange,
  flat = false,
}: {
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
  flat?: boolean;
}) {
  const t = useT();
  const id = useId();
  const typed = typeof settings.companionName === "string" ? settings.companionName : "";

  return (
    <div className={flat ? CARD_ROW_INLINE : `${CARD} sm:flex-row sm:items-center sm:justify-between sm:gap-6`}>
      <Label layout="detached" htmlFor={id} className={ROW_TITLE}>
        {t("settings.features.companionName")}
      </Label>
      <Input
        id={id}
        type="text"
        className="sm:w-52"
        value={typed}
        maxLength={COMPANION_NAME_CAP}
        placeholder={DEFAULT_COMPANION_NAME}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => onSettingsChange({ ...settings, companionName: companionNameInput(e.target.value) })}
        onBlur={() => {
          const stored = companionNameToStore(typed);
          if (stored !== typed) onSettingsChange({ ...settings, companionName: stored });
        }}
      />
    </div>
  );
}
