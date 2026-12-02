// The call's words at the bigger sizes (LumenCallScreen.tsx): each new line comes
// in character by character with the newest one grey (transcript-reveal.ts).
// Lines already there when this mounts are drawn whole.

import { useEffect, useRef, useState } from "react";
import { cn } from "../lib/utils";
import { revealLiveSplit, revealSplit, type Revealed, type TranscriptLine } from "../chat/transcript-reveal";

function useReveal(lines: readonly TranscriptLine[]): (line: TranscriptLine) => Revealed {
	const arrived = useRef<Map<string, number> | null>(null);
	if (arrived.current === null) arrived.current = new Map(lines.filter((line) => !line.live).map((line) => [line.key, Number.NEGATIVE_INFINITY]));
	const seen = arrived.current;
	for (const line of lines) if (!seen.has(line.key)) seen.set(line.key, performance.now());
	const [now, setNow] = useState(() => performance.now());
	const at = (line: TranscriptLine) => {
		const elapsed = now - (seen.get(line.key) ?? Number.NEGATIVE_INFINITY);
		if (line.live) return revealLiveSplit(line.text, elapsed);
		return revealSplit(line.text, line.voice ? Number.POSITIVE_INFINITY : elapsed);
	};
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

export function CallTranscript({
	lines,
	compact = false,
	className,
}: {
	lines: readonly TranscriptLine[];
	compact?: boolean;
	className?: string;
}) {
	const at = useReveal(lines);
	return (
		// Reversed so the newest line holds the bottom without any scrolling of ours.
		<div className={cn("flex min-h-0 flex-col-reverse overflow-y-auto overscroll-contain", className)}>
			<div className="flex flex-col gap-2">
				{(compact ? lines.slice(-2) : lines).map((line) => (
					<p
						key={line.key}
						className={cn(
							"m-0 rounded-2xl px-3.5 py-2 text-[15px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground",
							line.who === "reader"
								? "max-w-[84%] self-end bg-chat-bubble"
								: "max-w-[92%] self-start bg-muted-soft",
						)}
					>
						<Words revealed={at(line)} />
					</p>
				))}
			</div>
		</div>
	);
}
