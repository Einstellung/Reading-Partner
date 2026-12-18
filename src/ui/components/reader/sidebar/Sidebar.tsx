// The reader's left panel (docs/54, and docs: touch/iPad adaptation). It has two
// forms and one implementation: below `lg` it is a drawer that slides in over
// the reader and dims the page behind it, at `lg` and up a column standing in
// the flow beside the page, with no backdrop and nothing to dismiss. Which one
// is showing is decided entirely by the variants below — sidebar-column.ts says
// why 1024px, and carries the two behaviours CSS cannot express (whether a jump
// shuts the panel, and whether its open state is remembered).
//
// The toggle in the top bar opens both. Three tabs live along its top:
// Outline, Marks (annotations) and Prep (docs/09) — one Prep tab, because a
// document gets one kind of prep material and the panel shows whichever it is.
// AI observations are not among them: they are per topic (docs/02, docs/31) and
// live in the topic's own sidebar, which is now the only place they are.
//
// At the right end of the tab row, whichever tab is open, a quiet line says
// where the reader is in the book. The page number lives here and nowhere over
// the page, where any label would sit on body text.
//
// Pure and controlled: App owns `open`/`tab` state and the toggle; this renders
// the backdrop, the panel, the tab row with the page line, and forwards clicks.
//
// The drawer's slide is a compositor-driven transform, so the reader never
// relayouts while it moves. The column never animates its width: every frame of
// a width transition is a viewport resize, the engine answers each one with a
// re-fit and the zoom plugin answers it again 150ms later (docs/pitfall/57), so
// the page would be re-laid-out a dozen times to arrive where one step puts it.
// Instead the column changes in one step and transforms carry the motion
// (reader-panel-transition.ts): the panel slides in from its edge while a copy
// of the page moves across to the book's new box and the engine re-fits under
// it, all on the compositor.

import type { ReactNode } from "react";
import { useT, type Translate } from "../../../../i18n";
import { IconHighlight, IconOutline, IconSparkle } from "../../base/icons";
import { Button } from "../../ui/button";
import { inertWhen } from "../../base/presence";
import OutlineView from "./OutlineView";
import TraceList from "./TraceList";
import type { Annotation } from "../types";
import type { Fulltext } from "../../../../fulltext/types";
import type { SupplementRef } from "../../../../platform/app/supplements";
import type { ViewStats } from "../../../../platform/app/reader-contract";
import { readerPageText } from "../reader-page-text";

export type SidebarTab = "outline" | "traces" | "prep";

// Drawer width: capped so a narrow window (portrait iPad, Split View) never
// gives it more than a reasonable slice of the viewport. The column is narrower
// — it is taken out of the page rather than laid over it, and 280px is the
// width at which an outline entry still fits on one line.
//
// Class strings and not a number in a style attribute: only a class can carry
// the breakpoint. `lg:` here is COLUMN_MIN_WIDTH_PX in sidebar-column.ts.
export const PANEL_WIDTH_CLASS = "w-[min(300px,85vw)] lg:w-[280px]";

function tabs(t: Translate): { id: SidebarTab; label: string; Icon: (p: { size?: number }) => JSX.Element }[] {
	return [
		{ id: "outline", label: t("reader.sidebar.outline"), Icon: IconOutline },
		{ id: "traces", label: t("reader.sidebar.marks"), Icon: IconHighlight },
		{ id: "prep", label: t("reader.sidebar.prep"), Icon: IconSparkle },
	];
}

const TAB_BTN = "rounded-lg px-2 text-muted-foreground can-hover:hover:text-foreground";
const TAB_BTN_ACTIVE = "bg-card text-foreground shadow-raised ring-1 ring-border-soft can-hover:hover:bg-card";

interface SidebarProps {
	open: boolean;
	tab: SidebarTab;
	// Where the reader is, for the page line in the tab row; null hides it (no
	// paged document on screen).
	stats: ViewStats | null;
	onSelectTab(tab: SidebarTab): void;
	// Dismiss the drawer (backdrop tap). The toggle button and Esc live in App.
	onClose(): void;
	// The book's own text — the Outline draws the book's chapters even while a
	// supplement is on screen (docs/67).
	fulltext: Fulltext | null;
	fulltextPending: boolean;
	bookTitle: string;
	supplements: readonly SupplementRef[];
	docId: string | null;
	bookId: string | null;
	displaySource(sourceUrl: string | undefined): string;
	onNavigatePage(page: number): void;
	onOpenBook(): void;
	onOpenSupplement(hash: string): void;
	annotations: Annotation[];
	selectedId?: string | null;
	// Passed to the trace list, which asks it per row whether the mark's
	// conversation is still on this device.
	hasThread(threadId: string): boolean;
	onSelectAnnotation(id: string): void;
	onDeleteAnnotation(id: string): void;
	onOpenThread(id: string): void;
	// The prep tab's content, owned by App (state, callbacks, note loading).
	prepPanel: ReactNode;
	// Show the Prep tab only when the document uses paper reference prep.
	showPrepTab?: boolean;
}

export default function Sidebar({
	open,
	tab,
	stats,
	onSelectTab,
	onClose,
	fulltext,
	fulltextPending,
	bookTitle,
	supplements,
	docId,
	bookId,
	displaySource,
	onNavigatePage,
	onOpenBook,
	onOpenSupplement,
	annotations,
	selectedId,
	hasThread,
	onSelectAnnotation,
	onDeleteAnnotation,
	onOpenThread,
	prepPanel,
	showPrepTab = true,
}: SidebarProps) {
	const t = useT();
	const TABS = tabs(t).filter((item) => showPrepTab || item.id !== "prep");
	const effectiveTab = !showPrepTab && tab === "prep" ? "outline" : tab;
	const pageText = stats ? readerPageText(stats, t) : null;
	return (
		<>
			{/* Backdrop: dims the reader and catches the outside tap. Transparent and
			    click-through while closed so it never blocks the reader. Gone at
			    `lg`, where the column takes nothing from the reader — nothing to dim
			    and no outside tap to catch. */}
			<div
				className={
					"absolute inset-0 z-20 bg-black/25 backdrop-blur-[1px] transition-opacity duration-base ease-standard motion-reduce:transition-none lg:hidden " +
					(open ? "opacity-100" : "pointer-events-none opacity-0")
				}
				onClick={onClose}
				aria-hidden="true"
			/>

			{/* The panel. As a drawer it is parked off to the left when closed and a
			    transform brings it back, which keeps the slide off the main thread;
			    as a column it is an ordinary flex item, and a shut column is out of
			    the flow entirely so the page gets the width back. */}
			<aside
				className={
					`absolute left-0 top-0 z-30 flex h-full flex-col border-r border-border-soft bg-background pt-safe pb-safe pl-safe shadow-overlay [will-change:transform] transition-transform duration-slow ease-standard motion-reduce:transition-none ${PANEL_WIDTH_CLASS} lg:static lg:z-0 lg:flex-none lg:shadow-none lg:transition-none lg:[will-change:auto] ` +
					(open ? "translate-x-0" : "pointer-events-none -translate-x-full lg:hidden")
				}
				data-reader-panel=""
				aria-hidden={!open}
				{...inertWhen(!open)}
			>
				<div className="mx-2.5 my-2 flex flex-none items-center gap-1.5">
					{/* The tabs as one segmented control; the page line beside it. */}
					<div className="flex flex-none items-center gap-1 rounded-xl bg-muted/80 p-1 ring-1 ring-border-soft/70">
					{TABS.map(({ id, label, Icon }) => {
						const active = effectiveTab === id;
						return (
							<Button
								key={id}
								type="button"
								variant="ghost"
								size="tab"
								className={`${TAB_BTN} ${active ? TAB_BTN_ACTIVE : ""}`}
								title={label}
								aria-label={label}
								aria-pressed={active}
								onClick={() => onSelectTab(id)}
							>
								<Icon size={18} />
								{active && <span className="text-[13px] font-medium">{label}</span>}
							</Button>
						);
					})}
					</div>
					{/* One line high and wrapping: the printed page drops to the
					    clipped second line when it does not fit beside the
					    position, so only "8 / 165" shows. */}
					{pageText && (
						<div
							data-reader-folio
							className="flex h-4 min-w-0 flex-1 flex-wrap justify-end gap-x-1.5 overflow-hidden pr-2 pl-2 text-[12px] leading-4 whitespace-nowrap text-faint-foreground [font-variant-numeric:tabular-nums]"
						>
							<span>{pageText.blocks}</span>
							{pageText.printed && <span>{pageText.printed}</span>}
						</div>
					)}
				</div>

				<div className="min-h-0 flex-1">
					{effectiveTab === "outline" ? (
						<OutlineView
							outline={fulltext?.outline ?? []}
							pending={fulltextPending}
							bookTitle={bookTitle}
							supplements={supplements}
							docId={docId}
							bookId={bookId}
							page={stats ? stats.pageIndex + 1 : null}
							visible={open}
							displaySource={displaySource}
							onNavigatePage={onNavigatePage}
							onOpenBook={onOpenBook}
							onOpenSupplement={onOpenSupplement}
						/>
					) : effectiveTab === "traces" ? (
						<TraceList
							annotations={annotations}
							selectedId={selectedId}
							hasThread={hasThread}
							onSelect={onSelectAnnotation}
							onDelete={onDeleteAnnotation}
							onOpenThread={onOpenThread}
						/>
					) : (
						prepPanel
					)}
				</div>
			</aside>
		</>
	);
}
