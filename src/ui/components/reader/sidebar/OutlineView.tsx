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
// sidebar (ListRow's selected row). When the list comes into view it is scrolled to that chapter if it
// is off-screen; after that the mark follows the reader and the list stays
// where the reader put it.

import { useLayoutEffect, useRef } from "react";
import { outlineRows, revealScrollTop, ruleAt, type OutlineRow } from "./outline-rows";
import type { SupplementRef } from "../../../../platform/app/supplements";
import type { OutlineItem } from "../../../../fulltext/types";
import { useT } from "../../../../i18n";
import { cn } from "../../lib/utils";
import { Skeleton } from "../../ui/skeleton";
import { ListRow } from "../../ui/list-row";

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

// The rows are ListRows (ui/list-row.tsx): the sidebar's are compact (36px
// under a mouse, 44px under a finger, a 2px gap and a rounded fill like the app
// sidebar's), the sheet's comfortable (48px, edge to edge, hairlines). The
// inset of the sidebar's fills comes out of the indents, so the text stands
// where a flush row put it.
const SIZES: Record<
	OutlineSize,
	{ list: string; empty: string; emptyKey: "reader.outline.emptyDocument" | "reader.outline.emptyBook"; density: "compact" | "comfortable"; row: string; indent: number; plain: string; title: string; page: string }
> = {
	sidebar: {
		list: "flex h-full flex-col gap-rows overflow-y-auto px-1.5 py-1",
		empty: "px-3 py-6 text-center text-ui text-faint-foreground",
		emptyKey: "reader.outline.emptyDocument",
		density: "compact",
		row: "pr-1.5",
		indent: 6,
		plain: "pl-1.5",
		title: "min-w-0 flex-1 truncate",
		page: "shrink-0 [font-variant-numeric:tabular-nums] text-meta text-faint-foreground",
	},
	sheet: {
		list: "overflow-y-auto divide-y divide-border-subtle pb-safe-4",
		empty: "px-4 py-10 text-center text-[14px] text-faint-foreground",
		emptyKey: "reader.outline.emptyBook",
		density: "comfortable",
		row: "pr-4",
		indent: 16,
		plain: "pl-3",
		title: "min-w-0 flex-1 truncate",
		page: "flex-none [font-variant-numeric:tabular-nums] text-caption text-faint-foreground",
	},
};
// A supplement on screen, or the book while a supplement is: a lighter fill
// than the chapter the reader is in.
const ROW_CURRENT = "bg-accent";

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
		return (
			<div className="space-y-2.5 px-3 py-3" aria-hidden="true" data-placeholder="outline">
				<Skeleton className="h-3.5 w-3/4" />
				<Skeleton className="ml-3 h-3 w-3/5" />
				<Skeleton className="ml-3 h-3 w-2/3" />
				<Skeleton className="h-3.5 w-4/5" />
				<Skeleton className="ml-3 h-3 w-1/2" />
			</div>
		);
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
						<ListRow
							ref={row.current ? hereRef : undefined}
							density={s.density}
							className={s.row}
							selected={row.current}
							style={{ paddingLeft: s.indent + row.level * 14 }}
							aria-current={row.current ? "location" : undefined}
							onClick={() => onNavigatePage(row.page)}
						>
							<span className={s.title}>{row.title}</span>
							{/* One step darker on the fill, which the faint tone falls short on. */}
							<span className={cn(s.page, row.current && "text-muted-foreground")}>{row.page}</span>
						</ListRow>
					) : row.kind === "book" ? (
						<ListRow
							density={s.density}
							className={cn(s.row, s.plain, row.current && ROW_CURRENT)}
							onClick={onOpenBook}
						>
							<span className={s.title}>{row.title}</span>
						</ListRow>
					) : (
						<ListRow
							density={s.density}
							className={cn(s.row, s.plain, row.current && ROW_CURRENT)}
							onClick={() => onOpenSupplement(row.hash)}
						>
							<span className={s.title}>{row.title}</span>
							{row.source && (
								<span className="shrink-0 text-meta text-faint-foreground">{row.source}</span>
							)}
						</ListRow>
					)}
				</div>
			))}
		</div>
	);
}

function rowKey(row: OutlineRow, i: number): string {
	return row.kind === "supplement" ? `s-${row.hash}` : `${row.kind}-${i}`;
}
