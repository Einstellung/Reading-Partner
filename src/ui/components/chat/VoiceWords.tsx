import { useEffect, useState } from "react";
import { revealLiveSplit } from "./transcript-reveal";

export function VoiceWords({ text }: { text: string }) {
  const [began] = useState(() => performance.now());
  const [now, setNow] = useState(began);
  const at = revealLiveSplit(text, now - began);
  useEffect(() => {
    if (at.complete) return;
    const frame = requestAnimationFrame(() => setNow(performance.now()));
    return () => cancelAnimationFrame(frame);
  }, [at.complete, now]);
  return (
    <>
      {at.done}
      {at.tail && <span data-voice-tail className="text-faint-foreground">{at.tail}</span>}
    </>
  );
}
