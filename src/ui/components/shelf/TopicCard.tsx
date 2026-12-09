// One topic on the shelf: the covers of the books it was most recently read
// against, its name and how many files it holds. Nothing else — reading
// position, marks and last-opened all belong to a book, not to the question the
// books are read against, and a grid of numbers stops being a shelf.
//
// The ordering, the cells and the labels are in topic-shelf.ts; this file
// renders them and binds the events.

import { useMemo } from "react";
import { useT } from "../../../i18n";
import type { Topic } from "../../../platform/app/topics";
import { CARD_LABEL, CARD_META, CARD_TITLE, GRID_ITEM, TOPIC_CARD_FACE } from "./cardStyles";
import { staggerStyle } from "../base/motion";
import { cn } from "../lib/utils";
import CardMenu from "./CardMenu";
import CoverBand from "./CoverBand";
import TopicCardButton from "./TopicCardButton";
import { coverTiles, fileCountLabel } from "./topic-shelf";

export default function TopicCard(props: {
  topic: Topic;
  onOpen: () => void;
  // The card menu, when the screen has somewhere to put its dialogs. Today shows
  // the same cards without it: that screen opens things, and renaming a topic is
  // done where the topics are.
  onRename?: () => void;
  onDelete?: () => void;
  // Where it sits in its grid, for the staggered entrance (base/motion.ts).
  // Without one every card rises at once.
  index?: number;
}) {
  const t = useT();
  const { topic } = props;
  const tiles = useMemo(() => coverTiles(topic), [topic]);
  const hasMenu = Boolean(props.onRename && props.onDelete);

  return (
    <li className={GRID_ITEM} style={staggerStyle(props.index ?? 0)}>
      <TopicCardButton onClick={props.onOpen}>
        <span className={TOPIC_CARD_FACE}>
          <CoverBand tiles={tiles} />
          <span className={cn(CARD_LABEL, !hasMenu && "pr-2.5")}>
            <span className={CARD_TITLE}>{topic.name}</span>
            <span className={CARD_META}>{fileCountLabel(topic.files.length)}</span>
          </span>
        </span>
      </TopicCardButton>

      {/* Outside the card's button rather than inside it: a button inside a
          button is neither valid nor clickable. It sits over the label strip,
          whose right padding is its room; the target is 44px and reaches up
          over the bottom of the cover, the glyph is small. */}
      {props.onRename && props.onDelete && (
        <div className="absolute right-0 bottom-0">
          <CardMenu
            label={t("library.card.actionsFor", { name: topic.name })}
            items={[
              { label: t("library.card.rename"), onSelect: props.onRename },
              // The confirmation is a dialog the screen owns: a menu row cannot
              // be its trigger, because picking the row closes the menu and
              // would take the dialog down with it.
              { label: t("library.card.delete"), onSelect: props.onDelete, destructive: true },
            ]}
          />
        </div>
      )}
    </li>
  );
}
