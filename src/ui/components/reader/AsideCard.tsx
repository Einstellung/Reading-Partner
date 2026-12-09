// The receipt a side conversation leaves on the lesson it was pulled out of
// (docs/03, docs/09). Not a turn of the lesson and not drawn as one: a footnote
// row set against the left rule, tucked up under the message it interrupted
// (the pull is in MessageList.tsx, which knows the row spacing it has to cancel).
//
// It is also a door. A side conversation opened out of a reply has no mark and
// no page, so nothing in the margins of the book leads back to it; the lesson's
// transcript is the only place it exists, and pressing the row reopens it.
//
// One card carries every aside left in a row with nothing said in the lesson
// between them (reading/aside.ts). One of them is the row itself; several are
// collapsed to a count and open in place — a native disclosure, so the open
// state is the element's and nothing about it is written down.
// Presentational, Tailwind-only, like the other cards.

import {
  asideAnchorLabel,
  asideReceiptItems,
  asideReceiptSummary,
  type AsideCard,
  type AsideReceiptCardData,
  type AsideReceiptItem,
} from "../../../reading/aside";
import type { CardComponentProps, CardRegistryFor } from "../chat/chatParts";
import { useT } from "../../../i18n";
import { IconChevronRight } from "../base/icons";
import { Button } from "../ui/button";

// The rule down the left, which is what makes a run of rows read as one block
// of margin notes rather than as several stray lines. No display of its own:
// `display: flex` on a <details> is what stops WebKit hiding its closed
// content, and the rows do their own stacking.
const BLOCK = "border-l-2 border-muted-strong pl-3";

const LABEL =
  "shrink-0 text-[calc(0.6875rem*var(--chat-scale,1))] font-medium uppercase tracking-wider text-accent-line";

// A Button rather than a bare <button>: the 44px touch target belongs to the
// size table (ui/button.tsx), and these rows are pressed on a tablet.
function AsideReceiptRow({
  item,
  onOpen,
}: {
  item: AsideReceiptItem;
  onOpen: () => void;
}) {
  const t = useT();
  const anchor = asideAnchorLabel(item);
  return (
    <Button
      type="button"
      variant="ghost"
      size="footnote"
      title={item.question}
      // What the phone lesson's hold finds the row by, to offer deleting it
      // (phone/use-hold.ts sets data-held and data-leaving on it).
      data-aside-id={item.threadId}
      onClick={onOpen}
      // Held, the row reaches back over the block's rule and draws it itself,
      // so the highlight takes the row in with its rule (BLOCK: 2px + pl-3).
      className="w-full items-baseline justify-start gap-2 text-left text-muted-foreground transition-opacity duration-200 data-held:relative data-held:z-21 data-held:-ml-3.5 data-held:w-[calc(100%+0.875rem)] data-held:border-l-2 data-held:border-muted-strong data-held:pl-4 data-held:bg-card data-held:ring-2 data-held:ring-accent-line data-leaving:opacity-0"
    >
      <span className={LABEL}>{t("reader.aside.label")}</span>
      {anchor !== "" && (
        <span className="max-w-[10em] shrink-0 truncate tabular-nums text-faint-foreground">
          {anchor}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{item.question}</span>
      <span aria-hidden className="flex shrink-0 items-center text-faint-foreground">
        <IconChevronRight size={13} />
      </span>
    </Button>
  );
}

export function AsideReceiptCard({ payload, dispatch }: CardComponentProps<AsideReceiptCardData>) {
  const t = useT();
  const items = asideReceiptItems(payload);
  if (items.length === 0) return null;
  const rows = items.map((item) => (
    <AsideReceiptRow
      key={item.threadId}
      item={item}
      onOpen={() => dispatch({ kind: "navigate", to: "aside", arg: item.threadId })}
    />
  ));
  if (items.length === 1) return <div className={`${BLOCK} flex flex-col`}>{rows}</div>;
  return (
    <details className={`group ${BLOCK}`}>
      <Button
        asChild
        variant="ghost"
        size="footnote"
        className="flex w-full cursor-pointer items-baseline justify-start gap-2 text-left text-muted-foreground [&::-webkit-details-marker]:hidden"
      >
        <summary className="list-none">
          <span
            aria-hidden
            className="flex shrink-0 items-center text-faint-foreground transition-transform duration-fast ease-standard motion-reduce:transition-none group-open:rotate-90"
          >
            <IconChevronRight size={13} />
          </span>
          <span className={LABEL}>{t("reader.aside.label")}</span>
          <span className="min-w-0 flex-1 truncate tabular-nums">
            {asideReceiptSummary(items.length)}
          </span>
        </summary>
      </Button>
      <div className="flex flex-col">{rows}</div>
    </details>
  );
}

export const ASIDE_CARD_REGISTRY: CardRegistryFor<AsideCard["kind"]> = {
  aside: AsideReceiptCard,
};
