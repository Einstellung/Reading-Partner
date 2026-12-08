// Inset Grouped List chrome for minimalist Settings panels (Apple / Claude style).
// Preserves `CARD` export while providing grouped card containers (`CARD_GROUP`),
// row layouts (`CARD_ROW` / `CARD_ROW_INLINE`), and calm row typography.

export const CARD =
  "rounded-2xl border border-border-soft bg-card px-5 py-4 shadow-raised flex flex-col gap-3.5";

export const CARD_GROUP =
  "overflow-hidden rounded-2xl border border-border-soft bg-card shadow-raised divide-y divide-border-subtle";

export const CARD_ROW = "flex flex-col gap-3 px-5 py-4";

export const CARD_ROW_INLINE =
  "flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6";

export const ROW_TITLE = "text-[14px] font-medium leading-snug text-foreground";

export const ROW_HINT = "m-0 text-[12px] leading-relaxed text-faint-foreground";
