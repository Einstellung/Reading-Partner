import { appBox } from "../../../box";
import type { BoxItem } from "../../../box/types";
import { intakeBoxDestination, stateAfterFollow, staysUntilDecided, type DoorFocus } from "./box-jump";

export type DoorOpener = (date: string, focus: DoorFocus) => void;

let doorOpener: DoorOpener | null = null;
const boxWrites = new Map<string, Promise<void>>();

/** Lumen's way to open a pinned intake at the door. */
export function registerDoorOpener(open: DoorOpener): () => void {
  doorOpener = open;
  return () => {
    if (doorOpener === open) doorOpener = null;
  };
}

export function followBoxIntake(item: BoxItem, open = doorOpener): void {
  const destination = intakeBoxDestination(item);
  if (destination) open?.(destination.date, destination.focus);
}

function setBoxState(id: string, state: "told" | "dismissed"): Promise<void> {
  const previous = boxWrites.get(id) ?? Promise.resolve();
  const write = previous.catch(() => {}).then(async () => { await appBox().setState(id, state); });
  boxWrites.set(id, write);
  return write.finally(() => {
    if (boxWrites.get(id) === write) boxWrites.delete(id);
  });
}

/** An item leaves the unread box once delivered unless it is pinned. */
export async function markBoxItemTold(item: BoxItem): Promise<void> {
  const next = stateAfterFollow(item);
  if (next === "told") await setBoxState(item.id, next);
}

/** The card's ×: out of the box, unless the item stays until the reader decides. */
export function dismissBoxItem(item: BoxItem): void {
  if (staysUntilDecided(item)) return;
  void setBoxState(item.id, "dismissed").catch((error) => console.warn("could not dismiss the box card", error));
}
