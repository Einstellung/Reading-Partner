import type { ComponentProps, PointerEvent } from "react";
import { cn } from "../lib/utils";
import { TOPIC_CARD_TRIGGER } from "./cardStyles";

function clearTouchPress(event: PointerEvent<HTMLButtonElement>) {
  if (event.pointerType === "touch" && event.isPrimary) {
    event.currentTarget.removeAttribute("data-touch-pressing");
  }
}

export default function TopicCardButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      {...props}
      className={cn(TOPIC_CARD_TRIGGER, className)}
      // A touch can wait for the tap decision before :active (docs/pitfall/812).
      onPointerDown={(event) => {
        if (event.pointerType === "touch" && event.isPrimary) {
          event.currentTarget.setAttribute("data-touch-pressing", "");
        }
      }}
      onPointerUp={clearTouchPress}
      onPointerCancel={clearTouchPress}
      onLostPointerCapture={clearTouchPress}
    />
  );
}
