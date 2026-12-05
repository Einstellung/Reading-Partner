import { useLayoutEffect, useEffect, useRef, useState } from "react";
import type { VisualBody } from "../../../visuals/contract";
import { watchLiveVisual, type LiveVisualStatus } from "../../../visuals/frame/host";
import { visualSupported, watchVisualSnapshot } from "../../../visuals/frame/snapshot";

function VisualCard({ body }: { body: VisualBody }) {
  const box = useRef<HTMLDivElement>(null);
  const live = useRef<ReturnType<typeof watchLiveVisual>>();
  const [status, setStatus] = useState<LiveVisualStatus>("placeholder");
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const { caption, summary } = body.spec;
  const supported = visualSupported(body) && typeof IntersectionObserver !== "undefined" && typeof ResizeObserver !== "undefined";
  const hash = body.snapshot?.hash;

  useLayoutEffect(() => {
    if (!supported || !box.current) return;
    const watch = watchLiveVisual(box.current, body.spec, setStatus);
    live.current = watch;
    return () => {
      watch.dispose();
      live.current = undefined;
    };
    // A stored visual ID identifies one immutable spec.
  }, [body.id, supported]);
  useEffect(() => {
    setSnapshot(null);
    if (hash) return watchVisualSnapshot(hash, setSnapshot);
  }, [hash]);

  const action = status === "failed" ? "Try again" : "Open interactive visual";
  return (
    <figure className="m-0 flex w-full min-w-0 flex-col gap-1.5" data-visual={body.id}>
      <div className="relative aspect-[16/10] min-h-[240px] max-h-[480px] w-full overflow-hidden rounded-[14px] bg-background outline outline-1 -outline-offset-1 outline-border-soft">
        <div ref={box} className="absolute inset-0" />
        {status !== "ready" && (
          <div className="absolute inset-0 grid place-items-center" aria-busy={status === "loading"}>
            {snapshot && <img className="absolute inset-0 size-full object-contain" src={snapshot} alt="" draggable={false}
              onError={() => setSnapshot(null)} />}
            <div className={snapshot
              ? "absolute inset-x-0 bottom-0 flex justify-center p-3"
              : "relative flex max-w-[32rem] flex-col items-center gap-3 px-6 text-center"}>
              {!snapshot && <p className="text-sm leading-relaxed text-muted-foreground">{summary || caption}</p>}
              {status === "failed" && <span className="sr-only" role="status">The visual could not load.</span>}
              {supported && status !== "loading" && (
                <button type="button" className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-foreground can-hover:hover:bg-muted"
                  onClick={() => live.current?.activate()}>
                  {action}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {(caption || body.sources.length > 0) && (
        <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {caption && <span>{caption}</span>}
          {body.sources.length > 0 && (
            <span className="text-xs">Source{body.sources.length > 1 ? "s" : ""} · {body.sources.map(({ label }) => label).join(" · ")}</span>
          )}
        </figcaption>
      )}
    </figure>
  );
}

export default function VisualPart({ body }: { body: VisualBody }) {
  return <VisualCard key={body.id} body={body} />;
}
