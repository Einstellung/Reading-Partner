// Outline tab: the book's table of contents, navigable by page, with the book's
// supplements under a rule below it (docs/67 「辅助资料」). The outline is
// available even on scanned documents with no text layer, so gate only on
// `pending` / an empty list — never on fulltext.status.
//
// Always the book's chapters, even while a supplement is on screen: clicking one
// is how the reader gets back to the book, at the page they picked.
//
// Two sizes: the desktop sidebar's, and the phone's outline sheet (a thumb list,
// larger type, no supplements).
//
// The chapter the reader is in takes the selected look of the app's own
// sidebar. When the list comes into view it is scrolled to that chapter if it
// is off-screen; after that the mark follows the reader and the list stays
// where the reader put it.

import { useLayoutEffect, useRef } from "react";
import { outlineRows, revealScrollTop, ruleAt, type OutlineRow } from "./outline-rows";
import type { SupplementRef } from "../../../../platform/app/supplements";
import type { OutlineItem } from "../../../../fulltext/types";
import { useT } from "../../../../i18n";
import { cn } from "../../lib/utils";

interface OutlineViewProps {
	// The book's own outline, not the document on screen's.
	outline: readonly OutlineItem[];
	pending: boolean;
	size?: OutlineSize;
	bookTitle: string;
	supplements: readonly SupplementRef[];
	docId: string | null;
	bookId: string | null;
	// The page on screen, 1-based, for marking the chapter; null marks none.
	page?: number | null;
	// Whether the list can be seen. Each time it turns true the marked chapter
	// is brought into view.
	visible?: boolean;
	displaySource(sourceUrl: string | undefined): string;
	onNavigatePage(page: number): void;
	onOpenBook(): void;
	onOpenSupplement(hash: string): void;
}

type OutlineSize = "sidebar" | "sheet";

const SIZES: Record<
	OutlineSize,
	{ list: string; empty: string; emptyKey: "reader.outline.emptyDocument" | "reader.outline.emptyBook"; row: string; indent: number; plain: string; title: string; page: string }
> = {
	sidebar: {
		// Rows are inset rounded fills like the app sidebar's; the inset comes
		// out of the indents, so the text stands where a flush row put it.
		list: "h-full overflow-y-auto px-1.5 py-1",
		empty: "px-3 py-3 text-[13px] text-faint-foreground",
		emptyKey: "reader.outline.emptyDocument",
		// h-auto with generous padding on a coarse pointer keeps it a 44px target
		// without forcing the height on a mouse.
		row: "flex w-full items-baseline gap-2 rounded-md border-0 bg-transparent py-1.5 pr-1.5 text-left cursor-pointer can-hover:hover:bg-accent coarse:py-3",
		indent: 6,
		plain: "pl-1.5",
		title: "min-w-0 flex-1 truncate text-[13px] text-foreground",
		page: "shrink-0 [font-variant-numeric:tabular-nums] text-[11px] text-faint-foreground",
	},
	sheet: {
		list: "overflow-y-auto pb-safe-4",
		empty: "px-4 py-6 text-[14px] text-faint-foreground",
		emptyKey: "reader.outline.emptyBook",
		row: "flex w-full items-baseline gap-2 border-0 bg-transparent py-3 pr-4 text-left text-[15px] coarse:min-h-[44px] can-hover:hover:bg-muted",
		indent: 16,
		plain: "pl-3",
		title: "min-w-0 flex-1 truncate",
		page: "flex-none text-[12px] text-faint-foreground",
	},
};
const ROW_CURRENT = "bg-accent";
// The chapter the reader is in: AppSidebar's active row.
const ROW_HERE = "bg-secondary text-secondary-foreground can-hover:hover:bg-secondary";

export default function OutlineView({
	outline,
	pending,
	size = "sidebar",
	bookTitle,
	supplements,
	docId,
	bookId,
	page = null,
	visible = true,
	displaySource,
	onNavigatePage,
	onOpenBook,
	onOpenSupplement,
}: OutlineViewProps) {
	const t = useT();
	const rows = outlineRows({
		bookOutline: outline,
		bookTitle,
		supplements,
		docId,
		bookId,
		page,
		displaySource,
	});
	const s = SIZES[size];
	const here = rows.findIndex((r) => r.kind === "chapter" && r.current);
	const listRef = useRef<HTMLDivElement>(null);
	const hereRef = useRef<HTMLButtonElement>(null);
	// Owed a reveal since the list last came into view; paid once a chapter is
	// marked, which may be later if the outline is still loading.
	const owed = useRef(false);
	useLayoutEffect(() => {
		owed.current = visible;
	}, [visible]);
	useLayoutEffect(() => {
		const list = listRef.current;
		const row = hereRef.current;
		if (!owed.current || !list) return;
		owed.current = false;
		if (!row) return;
		const top = revealScrollTop(
			{ scrollTop: list.scrollTop, height: list.clientHeight },
			{ top: row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop, height: row.offsetHeight },
		);
		if (top !== null) list.scrollTop = top;
	}, [visible, here]);
	if (pending && rows.length === 0) {
		return <div className={s.empty}>{t("reader.outline.loading")}</div>;
	}
	if (rows.length === 0) {
		return <div className={s.empty}>{t(s.emptyKey)}</div>;
	}
	const rule = ruleAt(rows);
	return (
		<div ref={listRef} className={s.list}>
			{rows.map((row, i) => (
				<div key={rowKey(row, i)} className={i === rule ? "mt-1 border-t border-border pt-1" : undefined}>
					{row.kind === "chapter" ? (
						<button
							ref={row.current ? hereRef : undefined}
							type="button"
							className={cn(s.row, row.current && ROW_HERE)}
							style={{ paddingLeft: s.indent + row.level * 14 }}
							aria-current={row.current ? "location" : undefined}
							onClick={() => onNavigatePage(row.page)}
						>
							<span className={s.title}>{row.title}</span>
							{/* One step darker on the fill, which the faint tone falls short on. */}
							<span className={cn(s.page, row.current && "text-muted-foreground")}>{row.page}</span>
						</button>
					) : row.kind === "book" ? (
						<button
							type="button"
							className={`${s.row} ${s.plain} ${row.current ? ROW_CURRENT : ""}`}
							onClick={onOpenBook}
						>
							<span className={s.title}>{row.title}</span>
						</button>
					) : (
						<button
							type="button"
							className={`${s.row} ${s.plain} ${row.current ? ROW_CURRENT : ""}`}
							onClick={() => onOpenSupplement(row.hash)}
						>
							<span className={s.title}>{row.title}</span>
							{row.source && (
								<span className="shrink-0 text-[11px] text-faint-foreground">{row.source}</span>
							)}
						</button>
					)}
				</div>
			))}
		</div>
	);
}

function rowKey(row: OutlineRow, i: number): string {
	return row.kind === "supplement" ? `s-${row.hash}` : `${row.kind}-${i}`;
}
