// Following a box item and pressing it away, wherever its card is drawn: in
// Lumen's own conversation (LumenTop) and in the book's lesson (App.tsx).
// The jump is planned by box-jump.ts; this runs its steps against the shell.
//
// The door conversation is Lumen's (LumenTop holds whether it is up), so a jump
// that ends there goes through the opener LumenTop registers.

import { appBox } from "../../../box";
import type { BoxItem } from "../../../box/types";
import type { CompanionJumpTargets } from "./CompanionCorner";
import { planItemJump, stateAfterFollow, staysUntilDecided, type DoorFocus, type Place } from "./box-jump";

export type DoorOpener = (date: string, focus?: DoorFocus) => void;

let doorOpener: DoorOpener | null = null;

/** LumenTop's way to open its door conversation on a day. Returns the unregister. */
export function registerDoorOpener(open: DoorOpener): () => void {
	doorOpener = open;
	return () => {
		if (doorOpener === open) doorOpener = null;
	};
}

export interface FollowHost {
	targets: CompanionJumpTargets;
	/** Before the steps run, unless one of them is the door conversation itself. */
	leaveDoor?(): void;
	/** Defaults to the registered opener. */
	openDoor?: DoorOpener;
	/** Why the item cannot be reached from here, or null once it can. */
	say?(note: string | null): void;
}

/** Go where the item points, then move it on in the box. */
export async function followBoxItem(item: BoxItem, place: Place, host: FollowHost): Promise<void> {
	const jump = planItemJump(item, place);
	if (jump.unreachable) {
		host.say?.(jump.unreachable);
		return;
	}
	host.say?.(null);
	if (!jump.steps.some((step) => step.step === "open-door-chat")) host.leaveDoor?.();
	const { targets } = host;
	for (const step of jump.steps) {
		switch (step.step) {
			case "open-book":
				await targets.openBook?.(step.bookId);
				break;
			case "go-to-page":
				targets.goToPage?.(step.page);
				break;
			case "open-thread":
				targets.openThread?.(step.bookId, step.threadId);
				break;
			case "open-annotation":
				targets.openAnnotation?.(step.annotationId);
				break;
			case "go-to-meals":
				targets.goToMeals();
				break;
			case "open-book-conversation":
				await targets.openBookConversation?.(step.bookId, step.threadId);
				break;
			case "open-coach":
				await targets.openCoach?.(step.outlineId);
				break;
			case "open-retell":
				await targets.openRetell?.(step.retellId);
				break;
			case "open-door-chat":
				(host.openDoor ?? doorOpener)?.(step.date, step.focus);
				break;
		}
	}
	markBoxItemTold(item);
}

/** A followed card leaves the unread box unless it is pinned. */
export function markBoxItemTold(item: BoxItem): void {
	const next = stateAfterFollow(item);
	if (next) void appBox().setState(item.id, next);
}

/** The card's ×: out of the box, unless the item stays until the reader decides. */
export function dismissBoxItem(item: BoxItem): void {
	if (staysUntilDecided(item)) return;
	void appBox().setState(item.id, "dismissed");
}
