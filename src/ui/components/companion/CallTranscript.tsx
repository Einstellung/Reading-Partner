// The call's words at the bigger sizes (LumenCallScreen.tsx): each new line comes
// in character by character with the newest one grey (transcript-reveal.ts).
// Lines already there when this mounts are drawn whole.

import { useEffect, useRef, useState } from "react";
import { cn } from "../lib/utils";
import { revealSplit, type Revealed, type TranscriptLine } from "./transcript-reveal";

function useReveal(lines: readonly TranscriptLine[]): (line: TranscriptLine) => Revealed {
	const arrived = useRef<Map<string, number> | null>(null);
	if (arrived.current === null) arrived.current = new Map(lines.map((line) => [line.key, Number.NEGATIVE_INFINITY]));
	const seen = arrived.current;
	for (const line of lines) if (!seen.has(line.key)) seen.set(line.key, performance.now());
	const [now, setNow] = useState(() => performance.now());
	const at = (line: TranscriptLine) => revealSplit(line.text, now - (seen.get(line.key) ?? Number.NEGATIVE_INFINITY));
	const moving = lines.some((line) => !at(line).complete);
	useEffect(() => {
		if (!moving) return;
		const frame = requestAnimationFrame(() => setNow(performance.now()));
		return () => cancelAnimationFrame(frame);
	}, [moving, now]);
	return at;
}

function Words({ revealed }: { revealed: Revealed }) {
	return (
		<>
			{revealed.done}
			{revealed.tail && <span className="text-faint-foreground">{revealed.tail}</span>}
		</>
	);
}

export function CallTranscript({ lines, className }: { lines: readonly TranscriptLine[]; className?: string }) {
	const at = useReveal(lines);
	return (
		// Reversed so the newest line holds the bottom without any scrolling of ours.
		<div className={cn("flex min-h-0 flex-col-reverse overflow-y-auto", className)}>
			<div className="flex flex-col gap-3">
				{lines.map((line) => (
					<p
						key={line.key}
						className={cn(
							"m-0 text-[15px] leading-relaxed",
							line.who === "reader"
								? "max-w-[80%] self-end rounded-2xl bg-muted px-3 py-1.5 text-foreground"
								: "max-w-[92%] text-foreground",
						)}
					>
						<Words revealed={at(line)} />
					</p>
				))}
			</div>
		</div>
	);
}

/** The last line alone, under Lumen at the whole-screen size. */
export function CallCaption({ line, className }: { line: TranscriptLine | null; className?: string }) {
	const lines = line ? [line] : [];
	const at = useReveal(lines);
	return (
		<p className={cn("m-0 min-h-[3lh] text-center text-[16px] leading-relaxed text-muted-foreground", className)}>
			{line && <Words revealed={at(line)} />}
		</p>
	);
}
