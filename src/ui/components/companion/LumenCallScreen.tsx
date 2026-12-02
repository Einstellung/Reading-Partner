// What is under Lumen at the call's bigger sizes (lumen-stage.ts). Lumen himself,
// his pill and the call's keys are LumenTop's and stand over this.
//
// - half (phone): the top half is his, the bottom half the transcript with the
//   composer kept under it; the grip on the boundary drags between sizes.
// - full (phone, iPad, desktop): the whole screen with the latest bubbles low.
//
// The words are today's conversation at the door, where the call writes what
// is said as it settles (soul/voice/live/call-transcript.ts).

import { useMemo, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { useT } from "../../../i18n";
import { IconMic, IconMicOff, IconSend } from "../base/icons";
import { useKeyboardRoom } from "../common/useKeyboardInset";
import { cn } from "../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { OVERLAY_Z } from "../ui/overlay";
import { CallTranscript } from "./CallTranscript";
import { expandedHeadLayout } from "./call-screen-layout";
import { usePhoneLumen } from "./phone-row";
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

const GLOW = "bg-[radial-gradient(ellipse_75%_72%_at_50%_34%,rgb(96_140_255/0.14),transparent_82%)]";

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
	const phone = usePhoneLumen().live;
	const keyboard = useKeyboardRoom();
	const half = stage === "half";
	const chat = useDoorChat({});
	const lines = useMemo(() => transcriptLines(chat.messages), [chat.messages]);
	const field = useRef<HTMLInputElement>(null);
	const [draft, setDraft] = useState("");
	const text = draft.trim();
	const send = (event: FormEvent) => {
		event.preventDefault();
		if (!text) return;
		setDraft("");
		void chat.send(text);
	};

	return (
		<div
			data-lumen-call={stage}
			className={cn(
				"absolute inset-0 flex flex-col overflow-hidden bg-background motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300",
				OVERLAY_Z.floating,
				expandedHeadLayout(stage, phone),
				keyboard.cramped && "[&+div:has([data-lumen=head])]:invisible",
				phone && "[&:has(~div_[data-lumen=mic][aria-pressed=true])_[data-call-mic=on]]:hidden",
				phone && "[&:has(~div_[data-lumen=mic][aria-pressed=true])_[data-call-mic=off]]:inline-flex",
			)}
		>
			<div
				aria-hidden
				className={cn("pointer-events-none absolute inset-x-0 top-0", GLOW, half ? "h-(--call-hero-height)" : "h-full")}
			/>
			<div
				className={cn(
					"relative mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col pr-safe-4 pl-safe-4",
					phone ? "pb-safe-3" : "pb-safe-10",
				)}
				style={{ paddingBottom: phone ? keyboard.padding : undefined }}
			>
				<div
					aria-hidden
					className={cn("shrink-0", !half ? "flex-1" : !keyboard.cramped && "h-(--call-hero-height)")}
				/>
				{half && !keyboard.cramped && (
					<Grip handlers={grip} label={t("shell.companion.grip")} className="mx-auto mt-4 shrink-0" />
				)}
				<CallTranscript
					lines={lines}
					compact={!half}
					className={cn(
						"pb-2",
						half ? "flex-1" : "max-h-[min(32dvh,12rem)] pt-2 [mask-image:linear-gradient(transparent,black_0.5rem)]",
					)}
				/>
				{phone && !half && !keyboard.cramped && (
					<Grip handlers={grip} label={t("shell.companion.grip")} className="mx-auto -mt-1 shrink-0" />
				)}
				{phone && (
					<form
						onSubmit={send}
						className="flex shrink-0 items-center gap-1 rounded-full bg-card shadow-[0_2px_12px_rgb(0_0_0/0.08)] focus-within:ring-1 focus-within:ring-ring"
					>
						<Button
							type="button"
							size="composer"
							variant="ghost"
							aria-label={t("chat.composer.switchToKeyboard")}
							onClick={() => field.current?.focus()}
							className="shrink-0 text-lg font-normal text-muted-foreground"
						>
							<span aria-hidden>+</span>
						</Button>
						<Input
							ref={field}
							value={draft}
							onChange={(event) => setDraft(event.target.value)}
							aria-label={placeholder}
							placeholder={placeholder}
							className="flex-1 border-0 bg-transparent px-0 outline-none placeholder:text-faint-foreground"
						/>
						{text ? (
							<Button type="submit" size="composer" variant="ghost" aria-label={t("chat.composer.send")}>
								<IconSend size={17} />
							</Button>
						) : (
							<div aria-hidden className="pointer-events-none grid w-11 shrink-0 place-items-center text-muted-foreground">
								<span data-call-mic="on"><IconMic size={16} /></span>
								<span data-call-mic="off" className="hidden"><IconMicOff size={16} /></span>
							</div>
						)}
					</form>
				)}
			</div>
		</div>
	);
}
