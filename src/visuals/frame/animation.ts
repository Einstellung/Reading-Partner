/** Suspend model frame callbacks even on browsers that keep offscreen iframes ticking. */
export function controlAnimation() {
  const request = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  const callbacks = new Map<number, { callback: FrameRequestCallback; scheduled?: number }>();
  let nextId = 0;
  let pausedAt: number | undefined;
  let elapsedPaused = 0;

  function schedule(id: number, entry: { callback: FrameRequestCallback; scheduled?: number }) {
    entry.scheduled = request((time) => {
      callbacks.delete(id);
      entry.callback(time - elapsedPaused);
    });
  }

  window.requestAnimationFrame = (callback) => {
    const id = ++nextId;
    const entry = { callback };
    callbacks.set(id, entry);
    if (pausedAt === undefined) schedule(id, entry);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    const entry = callbacks.get(id);
    if (entry?.scheduled !== undefined) cancel(entry.scheduled);
    callbacks.delete(id);
  };

  return {
    pause(paused: boolean) {
      if (paused && pausedAt === undefined) {
        pausedAt = performance.now();
        for (const entry of callbacks.values()) if (entry.scheduled !== undefined) cancel(entry.scheduled);
      } else if (!paused && pausedAt !== undefined) {
        elapsedPaused += performance.now() - pausedAt;
        pausedAt = undefined;
        for (const [id, entry] of callbacks) schedule(id, entry);
      }
      document.documentElement.toggleAttribute("data-paused", paused);
    },
    dispose() {
      for (const id of callbacks.keys()) window.cancelAnimationFrame(id);
    },
  };
}
