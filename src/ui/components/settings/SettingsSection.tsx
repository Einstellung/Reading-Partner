// One group of settings rows: calm section heading + either an inset-grouped
// card (`grouped`) or loose cards. One place so every settings panel shares
// consistent rhythm and hairline grouping.

import { CARD_GROUP } from "./cardStyles";

export function SettingsSection({
  title,
  grouped = false,
  children,
}: {
  title: string;
  grouped?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mt-0 mb-2.5 px-1 text-[12px] font-medium tracking-[0.04em] text-muted-foreground">
        {title}
      </h2>
      {grouped ? (
        <div className={CARD_GROUP}>{children}</div>
      ) : (
        <div className="flex flex-col gap-3">{children}</div>
      )}
    </section>
  );
}

export const SETTINGS_PANEL = "flex flex-col gap-7";
