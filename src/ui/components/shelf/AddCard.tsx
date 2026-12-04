// The last tile in a grid: the one that adds something rather than opening it.
// Same two pieces as a card, so it is the same size as the cards beside it: a
// grid of books passes the book label's class, whose strip is taller.

import { cn } from "../lib/utils";
import { ADD_CARD, ADD_CARD_BOX, ADD_TOPIC_CARD_FACE, CARD_LABEL } from "./cardStyles";
import TopicCardButton from "./TopicCardButton";

export default function AddCard(props: {
  topic?: boolean;
  label: string;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
  labelClassName?: string;
}) {
  const CardButton = props.topic ? TopicCardButton : "button";
  const body = (
    <>
      <span className={ADD_CARD_BOX}>
        <span aria-hidden className="text-[30px] leading-none font-light">
          +
        </span>
        <span className="text-[13px]">{props.label}</span>
      </span>
      <span className={props.labelClassName ?? CARD_LABEL} />
    </>
  );
  return (
    <li className="min-w-0">
      <CardButton
        className={cn(props.topic ? "text-center" : ADD_CARD, "disabled:cursor-default disabled:opacity-60")}
        title={props.title}
        disabled={props.disabled}
        onClick={props.onClick}
      >
        {props.topic ? <span className={ADD_TOPIC_CARD_FACE}>{body}</span> : body}
      </CardButton>
    </li>
  );
}
