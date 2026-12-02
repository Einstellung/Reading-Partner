// What is under Lumen at the call's bigger sizes (lumen-stage.ts). Lumen himself,
// his pill and the call's keys are LumenTop's and stand over this.
//
// - half (phone): the top half is his, the bottom half the transcript with the
//   composer kept under it; the grip on the boundary drags between sizes.
// - full (phone, iPad, desktop): the whole screen, and the last line under him.
//
// The words are today's conversation at the door, where the call writes what
// is said as it settles (soul/voice/live/call-transcript.ts).

import { useMemo, useState, type FormEvent, type PointerEvent } from "react";
import { useT } from "../../../i18n";
import { IconSend } from "../base/icons";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { OVERLAY_Z } from "../ui/overlay";
import { CallCaption, CallTranscript } from "./CallTranscript";
import { transcriptLines } from "./transcript-reveal";
import { useDoorChat } from "./use-door-chat";

export interface GripHandlers {
	onPointerDown(event: PointerEvent<HTMLElement>): void;
	onPointerUp(event: PointerEvent<HTMLElement>): void;
	onPointerCancel(event: PointerEvent<HTMLElement>): void;
}

export function Grip({ handlers, label, className }: { handlers: GripHandlers; label: string; className?: string }) {
	return (
		<div
			role="separator"
			aria-label={label}
			title={label}
			className={cn("pointer-events-auto flex h-6 w-16 cursor-row-resize touch-none items-center justify-center select-none", className)}
			{...handlers}
		>
			<span aria-hidden className="h-1 w-9 rounded-full bg-border" />
		</div>
	);
}

// A soft light behind him, the same in both themes.
const GLOW = "bg-[radial-gradient(circle_at_50%_38%,rgb(96_140_255/0.16),transparent_62%)]";

export function LumenCallScreen({
	stage,
	grip,
	placeholder,
}: {
	stage: "half" | "full";
	grip: GripHandlers;
	placeholder: string;
}) {
	const t = useT();
	const chat = useDoorChat({});
	const lines = useMemo(() => transcriptLines(chat.messages), [chat.messages]);
	const [draft, setDraft] = useState("");
	const send = (event: FormEvent) => {
		event.preventDefault();
		const text = draft.trim();
		if (!text) return;
		setDraft("");
		void chat.send(text);
	};

	if (stage === "full") {
		return (
			<div
				className={cn(
					"fixed inset-0 bg-background motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300",
					OVERLAY_Z.floating,
				)}
			>
				<div aria-hidden className={cn("absolute inset-0", GLOW)} />
				<div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 px-8 pb-safe-10">
					<CallCaption line={lines[lines.length - 1] ?? null} className="max-w-xl" />
					<Grip handlers={grip} label={t("shell.companion.grip")} />
				</div>
			</div>
		);
	}

	return (
		<div className={cn("fixed inset-0 flex flex-col", OVERLAY_Z.floating)}>
			<div
				aria-hidden
				className={cn("h-1/2 flex-none bg-background motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300", GLOW)}
			/>
			<div className="flex min-h-0 flex-1 flex-col rounded-t-3xl border-t border-border bg-chat-surface shadow-[0_-8px_24px_rgb(0_0_0/0.06)] motion-safe:animate-in motion-safe:slide-in-from-bottom-1/4 motion-safe:duration-300">
				<Grip handlers={grip} label={t("shell.companion.grip")} className="mx-auto mt-1 flex-none" />
				<CallTranscript lines={lines} className="flex-1 px-4 pb-2" />
				<form onSubmit={send} className="flex flex-none items-center gap-2 px-3 pt-1 pb-safe-3">
					<Input
						value={draft}
						onChange={(event) => setDraft(event.target.value)}
						placeholder={placeholder}
						className="flex-1 rounded-full"
					/>
					<Button type="submit" size="icon" aria-label={t("chat.composer.send")} disabled={!draft.trim()}>
						<IconSend size={16} />
					</Button>
				</form>
			</div>
		</div>
	);
}
