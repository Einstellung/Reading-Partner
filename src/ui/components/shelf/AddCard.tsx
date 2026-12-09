// The last tile in a grid: the one that adds something rather than opening it.
// It stretches to its row's height, so it is the size of the cards beside it,
// and its ring and word are centred in the whole tile (cardStyles.ts ADD_CARD).

import { IconPlus } from "../base/icons";
import { staggerStyle } from "../base/motion";
import { cn } from "../lib/utils";
import {
  ADD_CARD,
  ADD_CARD_BOX,
  ADD_CARD_ITEM,
  ADD_CARD_LABEL,
  ADD_CARD_RING,
  ADD_TOPIC_CARD_FACE,
  ADD_TOPIC_CARD_TRIGGER,
  GRID_ITEM,
} from "./cardStyles";
import TopicCardButton from "./TopicCardButton";

export default function AddCard(props: {
  topic?: boolean;
  label: string;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
  // Where it sits in its grid, for the staggered entrance (base/motion.ts).
  index?: number;
}) {
  const CardButton = props.topic ? TopicCardButton : "button";
  const body = (
    <span className={ADD_CARD_BOX}>
      <span aria-hidden className={ADD_CARD_RING}>
        <IconPlus size={18} />
      </span>
      <span className={ADD_CARD_LABEL}>{props.label}</span>
    </span>
  );
  return (
    <li className={cn(GRID_ITEM, ADD_CARD_ITEM)} style={staggerStyle(props.index ?? 0)}>
      <CardButton
        className={cn(props.topic ? ADD_TOPIC_CARD_TRIGGER : ADD_CARD, "disabled:cursor-default disabled:opacity-60")}
        title={props.title}
        disabled={props.disabled}
        onClick={props.onClick}
      >
        {props.topic ? <span className={ADD_TOPIC_CARD_FACE}>{body}</span> : body}
      </CardButton>
    </li>
  );
}
