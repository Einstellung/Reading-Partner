import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { openLessonDoor } from "../../../reading/session/lesson-entry";
import { doorDate } from "../../../soul/door";
import { boxTapDestination } from "./box-destination";
import { followBoxIntake, registerDoorOpener } from "./box-follow";
import { registerDoorCloser } from "./door-leave";
import type { DoorFocus } from "./box-jump";
import type { BoxItems } from "./use-box-items";
import type { ChatBoxTap } from "./use-chat-box";

interface DoorOpen {
  date: string;
  focus?: DoorFocus;
  initialBox?: BoxItems;
  revealInitialBox?: true;
}

/** A head or case press appends to the chat on screen, or opens its destination. */
export function useLumenBox({
  box,
  bookId,
  inReader,
  readerChatOpen,
  onReaderChatTap,
}: {
  box: BoxItems;
  bookId: string | null;
  inReader: boolean;
  readerChatOpen: boolean;
  onReaderChatTap?: ChatBoxTap;
}) {
  const [door, setDoor] = useState<DoorOpen | null>(null);
  const [pending, setPending] = useState<{ bookId: string | null; box: BoxItems; opening?: true }>();
  const doorBoxTap = useRef<ChatBoxTap | null>(null);
  const closeDoor = useCallback(() => setDoor(null), []);
  const openDoorOn = useCallback((date: string, focus: DoorFocus) => setDoor({ date, focus }), []);
  useEffect(() => registerDoorOpener(openDoorOn), [openDoorOn]);
  useEffect(() => registerDoorCloser(closeDoor), [closeDoor]);

  useLayoutEffect(() => {
    if (!pending) return;
    if (pending.bookId !== bookId || door) setPending(undefined);
    else if (readerChatOpen && onReaderChatTap?.(pending.box, pending.opening)) setPending(undefined);
  }, [bookId, door, onReaderChatTap, pending, readerChatOpen]);

  const tap = (callDate?: string) => {
    switch (boxTapDestination({ doorOpen: door !== null, readerChatOpen, readingBook: inReader })) {
      case "door-chat":
        if (!doorBoxTap.current?.(box) && box.items.length) {
          setDoor((open) => open && { ...open, initialBox: box });
        }
        break;
      case "reader-chat":
        if (!onReaderChatTap?.(box) && box.items.length) setPending({ bookId, box });
        break;
      case "open-lesson":
        if (openLessonDoor(box.items.length ? (result) => {
          if (result === "brought" || result === "reopened") setPending({ bookId, box, opening: true });
        } : undefined)) break;
        // A reader that has not opened yet uses the door until its lesson is available.
        setDoor({ date: doorDate(), ...(box.items.length ? { initialBox: box, revealInitialBox: true } : {}) });
        break;
      case "open-door":
        setDoor({ date: callDate ?? doorDate(), ...(box.items.length ? { initialBox: box, revealInitialBox: true } : {}) });
        break;
    }
  };

  return { door, doorBoxTap, closeDoor, tap, followIntake: followBoxIntake };
}
