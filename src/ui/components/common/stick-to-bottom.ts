// Where a chat transcript's scroll position goes, and when it moves on its own.
//
// Opening a chat lands on its newest message (or its remembered place), and a
// pinned transcript keeps following the bottom as replies, live call turns, and
// cards stream in. The moment the reader scrolls or drags upward (wheel up,
// touch drag down, or leaving the bottom band), auto-follow stops immediately so
// the transcript never fights them while they read history, and the down-arrow
// appears when new content arrives below (`onBelow`).
//
// Scrolling back down to the bottom, tapping the down-arrow (`jumpToLatest`),
// or sending a new message re-pins the list to follow the newest content.
//
// The two shapes this runs in differ: in the call window the list is unbounded
// and an ancestor scrolls, in the reading bubble the list is capped and scrolls
// itself. Hence the walk for the scrolling element starts at the list and
// includes it, and a growth of a capped list shows up on its children, not on
// itself — so the children are observed too.
//
// A list can also be one that is remembered: `restore`/`remember` hand the
// position to a store that outlives the binding (common/scroll-memory.ts), so a
// transcript that unmounts and comes back opens where the reader left it. The
// place is read once at the bind and written once, in the same first pass that
// pins a list with nothing remembered, and the pin starts from the remembered
// state so that first growth does not drag the reader off the place.
//
// The container can change size under a list too: the phone allows room for
// the soft keyboard (docs/pitfall/443), and the scroller loses height with no
// scroll and no content change. While pinned, the list follows the bottom; when
// unpinned, resize keeps the offset and updates the arrow.

/** The part of a scroll container this needs. An Element satisfies it. */
export interface ScrollHost {
	scrollTop: number;
	readonly scrollHeight: number;
	readonly clientHeight: number;
	addEventListener(type: "scroll", handler: () => void): void;
	removeEventListener(type: "scroll", handler: () => void): void;
}

/** A place in the list, as the pin thinks of it. */
export interface StickPosition {
	top: number;
	// At the bottom is a state, not a place: it comes back as the pin, so a reply
	// that streamed while the reader was away is visible.
	stuck: boolean;
}

export interface StickOptions {
	/** How far above the bottom still counts as pinned while opening, in px. */
	threshold?: number;
	/** The scrolling element. Injected by the tests; found by the walk otherwise. */
	resolveHost?(list: Element): ScrollHost | null;
	/** Subscribes to whatever changes the rendered height. Injected by the tests. */
	observeContent?(list: Element, onChange: () => void): () => void;
	/** Subscribes to the scrolling element's own size. Injected by the tests. */
	observeHost?(host: ScrollHost, onChange: () => void): () => void;
	/** Where this list was left, if it is one that is remembered. Null = the bottom. */
	restore?(): StickPosition | null;
	/** Records where the reader is when they scroll or new content arrives. */
	remember?(at: StickPosition): void;
	/** Told when there is content below the visible area or the bottom is reached. */
	onBelow?(below: boolean): void;
}

const DEFAULT_THRESHOLD = 40;
// Scroll dimensions are rounded to integers while scrollTop can be fractional.
const SCROLL_ROUNDING = 1;
// Minimum downward finger movement (scrolling viewport up) to break auto-follow.
const TOUCH_UP_SLOP_PX = 6;

const SCROLLABLE = new Set(["auto", "scroll", "overlay"]);

// Whether this element is the one that scrolls: it must both be allowed to and
// have something to scroll. The allowance alone is not a test — an element can
// carry overflow-y:auto with nothing to scroll, while it is an ancestor that is
// height-constrained and therefore the one that actually scrolls.
function scrolls(el: Element): boolean {
	const view = el.ownerDocument?.defaultView;
	if (!view) return false;
	const overflowY = view.getComputedStyle(el).overflowY;
	return SCROLLABLE.has(overflowY) && el.scrollHeight > el.clientHeight;
}

/**
 * The nearest element that scrolls, starting at `el` itself. Falls back to the
 * document's scrolling element when the page as a whole is what moves.
 */
export function scrollableAncestor(el: Element): Element | null {
	for (let node: Element | null = el; node; node = node.parentElement) {
		if (scrolls(node)) return node;
	}
	return el.ownerDocument?.scrollingElement ?? null;
}

// The default height watcher: the list's own box, plus each child's, because a
// capped list stays the same size while its content grows inside it. The child
// set is re-taken whenever rows are added or removed, and re-observing reports
// each target once, so a new row is measured even in a capped list.
function observeContentDefault(list: Element, onChange: () => void): () => void {
	if (typeof ResizeObserver === "undefined") return () => {};
	const ro = new ResizeObserver(() => onChange());
	const sync = () => {
		ro.disconnect();
		ro.observe(list);
		for (const child of Array.from(list.children)) ro.observe(child);
	};
	sync();
	const mo = typeof MutationObserver === "undefined" ? null : new MutationObserver(sync);
	mo?.observe(list, { childList: true });
	return () => {
		ro.disconnect();
		mo?.disconnect();
	};
}

// The bindings by the list they were made on, so a view can reach the one its
// element sits in: to open at a selected row (holdInView), to end its opening
// (releaseOpening) or to go to its newest content (jumpToLatest).
interface Pin {
	hold(place: (host: ScrollHost) => void): void;
	release(): void;
	jump(smooth: boolean): void;
}
const pins = new WeakMap<Element, Pin>();

function pinOf(el: Element): Pin | null {
	for (let node: Element | null = el; node; node = node.parentElement) {
		const pin = pins.get(node);
		if (pin) return pin;
	}
	return null;
}

// Puts `el` in the middle of the host, by assigning scrollTop (instant, as in
// toBottom). The page's own scroller reports its box from the document's top.
function centre(host: ScrollHost, el: Element): void {
	if (!(host instanceof Element)) return;
	const box = el.getBoundingClientRect();
	const top = host === host.ownerDocument?.scrollingElement ? 0 : host.getBoundingClientRect().top;
	host.scrollTop += box.top - top - (host.clientHeight - box.height) / 2;
}

/**
 * Holds the pinned list `el` is in on `el` rather than on its newest content:
 * `el` is put in the middle now and again on every growth until the reader
 * scrolls, which hands the list back to them. Cards and markdown settling after
 * the scroll would otherwise take a list still counted as pinned back to the
 * bottom. A view opening a conversation at one of its rows uses this. Outside a
 * pinned list `el` is only scrolled into view. `place` is injected by the tests.
 */
export function holdInView(el: Element, place?: (host: ScrollHost) => void): void {
	const pin = pinOf(el);
	if (pin) pin.hold(place ?? ((host) => centre(host, el)));
	else el.scrollIntoView({ block: "center" });
}

/**
 * Releases any row hold (`holdInView`) once initial settling finishes. If the
 * list is at the bottom, sticky auto-follow remains active until the reader
 * scrolls or drags upward.
 */
export function releaseOpening(list: Element): void {
	pins.get(list)?.release();
}

/**
 * Takes the list to its bottom, clears "new content below", and re-pins it so
 * incoming streamed content continues to follow until the reader scrolls up.
 */
export function jumpToLatest(list: Element, smooth?: boolean): void {
	const view = list.ownerDocument?.defaultView;
	const reduced = view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
	pins.get(list)?.jump(smooth ?? !reduced);
}

function observeHostDefault(host: ScrollHost, onChange: () => void): () => void {
	if (typeof ResizeObserver === "undefined" || !(host instanceof Element)) return () => {};
	const ro = new ResizeObserver(() => onChange());
	ro.observe(host);
	return () => ro.disconnect();
}

/**
 * Binds `list` to the contract above: pinned to its bottom while following, and
 * unpinned immediately when the reader scrolls or drags upward. Returns the teardown.
 */
export function stickToBottom(list: Element, options: StickOptions = {}): () => void {
	const threshold = options.threshold ?? DEFAULT_THRESHOLD;
	const resolveHost = options.resolveHost ?? ((el: Element) => scrollableAncestor(el) as ScrollHost | null);
	const observeContent = options.observeContent ?? observeContentDefault;
	const observeHost = options.observeHost ?? observeHostDefault;
	const saved = options.restore?.() ?? null;
	const page = list.ownerDocument?.scrollingElement ?? null;
	let host: ScrollHost | null = null;
	// Whether the list automatically follows new content at the bottom.
	// Seeded from memory: started at true it would drag a reader who left
	// mid-history to the newest message on the first growth.
	let stuck = saved ? saved.stuck : true;
	// Set during an animated jumpToLatest so intermediate frames don't unpin.
	let jumping = false;
	// The place to go back to, until the first pass writes it. Null for a list left
	// at the bottom: that comes back as the pin, not as an offset.
	let place = saved && !saved.stuck ? saved.top : null;
	// The heights the last scroll event was measured against, the content's and
	// the container's. A scroll that comes with either changed came from the
	// layout, not from the reader.
	let seenHeight = 0;
	let seenClient = 0;
	let contentHeight = 0;
	let prevTop = 0;
	let touchStartY: number | null = null;
	// What the list is held on instead of its bottom (holdInView), and where the
	// hold last put it: the echo of that write is not the reader scrolling.
	let held: ((host: ScrollHost) => void) | null = null;
	let heldAt = 0;
	let below = false;
	let unobserveHost = () => {};
	let unlistenGestures = () => {};

	const distance = () => (host ? host.scrollHeight - host.clientHeight - host.scrollTop : 0);
	const setBelow = (next: boolean) => {
		if (next === below) return;
		below = next;
		options.onBelow?.(next);
	};
	const rememberPosition = () => {
		if (!host || place !== null) return;
		options.remember?.({ top: host.scrollTop, stuck: distance() <= SCROLL_ROUNDING });
	};
	const measured = () => {
		if (!host) return;
		seenHeight = host.scrollHeight;
		seenClient = host.clientHeight;
	};

	const onScroll = () => {
		if (!host) return;
		const height = host.scrollHeight;
		const client = host.clientHeight;
		const resized = height !== seenHeight || client !== seenClient;
		seenHeight = height;
		seenClient = client;
		if (held) {
			if (resized) {
				toHeld();
				return;
			}
			if (Math.abs(host.scrollTop - heldAt) <= 1) return;
			// The reader scrolled: the list is theirs again.
			held = null;
		}
		// A pinned list whose height moved under it: the browser may report that as
		// a scroll (anchoring), and reading the distance then would unpin it.
		if (resized && stuck) {
			toBottom();
			return;
		}
		const top = host.scrollTop;
		const movedUp = top < prevTop - SCROLL_ROUNDING;
		prevTop = top;
		const dist = distance();
		if (jumping) {
			if (movedUp) {
				jumping = false;
				stuck = false;
			} else if (dist <= threshold) {
				jumping = false;
				stuck = true;
				setBelow(false);
			}
		} else if (stuck) {
			if (dist > threshold) stuck = false;
		} else if (!movedUp && dist <= threshold) {
			stuck = true;
		}
		if (dist <= SCROLL_ROUNDING) setBelow(false);
		rememberPosition();
	};

	const bind = (next: ScrollHost | null) => {
		if (next === host) return;
		host?.removeEventListener("scroll", onScroll);
		unobserveHost();
		unlistenGestures();
		unobserveHost = () => {};
		unlistenGestures = () => {};
		host = next;
		host?.addEventListener("scroll", onScroll);
		if (host) unobserveHost = observeHost(host, onHostResize);
		if (host && typeof Element !== "undefined" && host instanceof Element) {
			const el = host;
			const onWheel = (e: Event) => {
				if ((e as WheelEvent).deltaY < 0) {
					stuck = false;
					jumping = false;
					held = null;
				}
			};
			const onTouchStart = (e: Event) => {
				const te = e as TouchEvent;
				touchStartY = te.touches?.length === 1 ? te.touches[0].clientY : null;
			};
			const onTouchMove = (e: Event) => {
				const te = e as TouchEvent;
				if (touchStartY === null || te.touches?.length !== 1) return;
				if (te.touches[0].clientY - touchStartY > TOUCH_UP_SLOP_PX) {
					stuck = false;
					jumping = false;
					held = null;
				}
			};
			const onTouchEnd = () => {
				touchStartY = null;
			};
			el.addEventListener("wheel", onWheel, { passive: true });
			el.addEventListener("touchstart", onTouchStart, { passive: true });
			el.addEventListener("touchmove", onTouchMove, { passive: true });
			el.addEventListener("touchend", onTouchEnd, { passive: true });
			el.addEventListener("touchcancel", onTouchEnd, { passive: true });
			unlistenGestures = () => {
				touchStartY = null;
				el.removeEventListener("wheel", onWheel);
				el.removeEventListener("touchstart", onTouchStart);
				el.removeEventListener("touchmove", onTouchMove);
				el.removeEventListener("touchend", onTouchEnd);
				el.removeEventListener("touchcancel", onTouchEnd);
			};
		}
		seenHeight = host?.scrollHeight ?? 0;
		seenClient = host?.clientHeight ?? 0;
		prevTop = host?.scrollTop ?? 0;
	};

	function onHostResize() {
		if (held) toHeld();
		else if (stuck) toBottom();
		else if (distance() <= SCROLL_ROUNDING) setBelow(false);
	}
	function toHeld() {
		if (!host || !held) return;
		held(host);
		heldAt = host.scrollTop;
		prevTop = host.scrollTop;
		measured();
	}

	function toBottom() {
		if (!host) return;
		// Assigning scrollTop is the instant scroll; scrollIntoView would animate
		// under `scroll-behavior: smooth` and never catch a list that keeps growing.
		host.scrollTop = host.scrollHeight - host.clientHeight;
		prevTop = host.scrollTop;
		measured();
		setBelow(false);
	}

	// Until the transcript overflows, the walk may return the document scroller.
	// Leave it alone, including when the keyboard scrolls the document, and
	// retry when the transcript gets taller.
	const settleHost = () => {
		if (host) return;
		const next = resolveHost(list);
		if (next !== page) bind(next);
	};

	const onContentChange = () => {
		settleHost();
		const height = host?.scrollHeight ?? 0;
		const grew = height > contentHeight;
		contentHeight = height;
		if (held) {
			toHeld();
			return;
		}
		// The place is written on the pass that pins a list with nothing remembered,
		// and let go of there. The pin is off from here, so the settling that
		// follows leaves the reader on the place.
		if (place !== null && host) {
			host.scrollTop = place;
			prevTop = host.scrollTop;
			place = null;
			return;
		}
		if (stuck) {
			jumping = false;
			toBottom();
			rememberPosition();
			return;
		}
		if (distance() <= SCROLL_ROUNDING) setBelow(false);
		else if (grew) setBelow(true);
		// A new row can leave the reader above the bottom without a scroll event.
		rememberPosition();
	};

	onContentChange();
	const unobserve = observeContent(list, onContentChange);

	const release = () => {
		held = null;
	};
	pins.set(list, {
		hold(at) {
			held = at;
			stuck = false;
			jumping = false;
			// A remembered place not yet written is overruled by the row asked for.
			place = null;
			settleHost();
			toHeld();
		},
		release,
		jump(smooth) {
			release();
			place = null;
			stuck = true;
			setBelow(false);
			settleHost();
			if (!host) return;
			const top = host.scrollHeight - host.clientHeight;
			if (smooth && host instanceof Element) {
				jumping = true;
				host.scrollTo({ top, behavior: "smooth" });
			} else {
				jumping = false;
				toBottom();
				rememberPosition();
			}
		},
	});
	return () => {
		pins.delete(list);
		unobserve();
		bind(null);
	};
}

