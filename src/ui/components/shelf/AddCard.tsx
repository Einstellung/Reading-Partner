// The last tile in a grid: the one that adds something rather than opening it.
// Same two pieces as a card, so it is the same size as the cards beside it: a
// grid of books passes the book label's class, whose strip is taller.

import { cn } from "../lib/utils";
import { ADD_CARD, ADD_CARD_BOX, CARD_LABEL } from "./cardStyles";

export default function AddCard(props: {
  label: string;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
  labelClassName?: string;
}) {
  return (
    <li className="min-w-0">
      <button
        className={cn(ADD_CARD, "disabled:cursor-default disabled:opacity-60")}
        title={props.title}
        disabled={props.disabled}
        onClick={props.onClick}
      >
        <span className={ADD_CARD_BOX}>
          <span aria-hidden className="text-[30px] leading-none font-light">
            +
          </span>
          <span className="text-[13px]">{props.label}</span>
        </span>
        <span className={props.labelClassName ?? CARD_LABEL} />
      </button>
    </li>
  );
}
