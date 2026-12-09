import { useEffect, useState } from "react";
import { useT } from "../../../i18n";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

import { ROW_TITLE } from "./cardStyles";

// The "API key" row of a voice card: a password field, Save, and "Connected"
// once a key is stored. What storing means is the card's (`save`); the row
// re-reads `has` after it so "Connected" reflects what actually landed.
export default function ApiKeyField({
  has,
  save,
  placeholder,
  replacePlaceholder,
}: {
  has(): Promise<boolean>;
  save(key: string): Promise<void>;
  placeholder: string;
  replacePlaceholder: string;
}) {
  const t = useT();
  const [configured, setConfigured] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    has().then(setConfigured);
  }, []);

  const saveKey = async () => {
    setBusy(true);
    try {
      await save(key);
      setKey("");
      setConfigured(await has());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Label layout="stack">
      <span className="flex items-center justify-between gap-2">
        <span className={ROW_TITLE}>{t("settings.apiKey")}</span>
        {configured && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-status-success-bg px-2.5 py-0.5 text-[11px] font-medium text-status-success">
            <span className="h-1.5 w-1.5 rounded-full bg-status-success" aria-hidden />
            {t("settings.connected")}
          </span>
        )}
      </span>
      <div className="flex gap-2">
        <Input
          type="password"
          placeholder={configured ? replacePlaceholder : placeholder}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <Button type="button" variant="soft" size="capsule" className="h-auto flex-none" disabled={busy || !key.trim()} onClick={saveKey}>
          {t("settings.save")}
        </Button>
      </div>
    </Label>
  );
}
