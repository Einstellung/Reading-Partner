// TraceList: the right-hand trace column — every mark the reader left on the
// book, under the two headings it has: what was drawn on the page, in document
// order, then what was drawn on a reply (docs/09). A read-only list with an AI
// thread shortcut and a swipe-to-delete on each row. Controlled; styled with
// Tailwind utilities.
//
// Deleting from here is the only way to get rid of an AI-pen mark: tapping one
// on the page opens its conversation, not the annotation editor, so the editor's
// Delete never comes within reach of it.
//
// The gesture itself is decided in swipe-action.ts, unit tested and DOM-free;
// this file binds pointer events, runs the commands that come back, and paints
// the offset. Reaching the Delete costs two separate acts, and neither of them
// is the swipe: uncover it, then press it.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useT, type Translate } from '../../../../i18n';
import { IconArea, IconHighlight, IconSparkle, IconTrash, IconUnderline } from '../../base/icons';
import { ListRow } from '../../ui/list-row';
import { cn } from '../../lib/utils';
import { Button } from '../../ui/button';
import { markDoorThread, traceGroups, type TraceGroupKey } from '../../../../reading/chat-marks';
import type { Annotation } from '../types';
import {
	SWIPE_ACTION_WIDTH,
	actionVisible,
	initSwipeState,
	rowClickAction,
	stepSwipe,
	trackedOpen,
	type SwipeInput,
	type SwipeState,
} from './swipe-action';

interface TraceListProps {
	annotations: Annotation[];
	selectedId?: string | null;
	// Whether this device still holds a conversation. A mark outlives the
	// conversation it opened (docs/09), so the id on it is not on its own a door.
	hasThread(threadId: string): boolean;
	onSelect(id: string): void;
	onDelete(id: string): void;
	onOpenThread?(id: string): void;
}

// What each group is. A mark drawn on a reply has no page to jump to, so the
// two are told apart here rather than left to read as one list with holes in it.
function groupTitle(t: Translate): Record<TraceGroupKey, string> {
	return {
		page: t('reader.trace.groupPage'),
		chat: t('reader.trace.groupChat'),
	};
}

// A comfortable ListRow (ui/list-row.tsx: 48px at least, hairlines between
// rows) at the sidebar's type size. The sliding content needs an opaque
// background of its own: the delete drawer sits behind it, and a translucent
// hover tint would show it through.
const ITEM = 'items-start gap-2 pl-3 pr-2 text-ui touch-pan-y';
const ITEM_REST = 'bg-background can-hover:hover:bg-accent active:bg-accent';
const ITEM_SELECTED =
	"bg-secondary can-hover:hover:bg-secondary-hover before:content-[''] before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary";

function TypeMark({ annotation }: { annotation: Annotation }) {
	// Region-select is retired; legacy image annotations still render on the page
	// (engine draws them) and list here with a placeholder icon, not a thumbnail.
	if (annotation.type === 'image') {
		return <span className="flex" style={{ color: annotation.color }}><IconArea size={18} /></span>;
	}
	const Icon = annotation.type === 'underline' ? IconUnderline : IconHighlight;
	return (
		<span className="flex" style={{ color: annotation.color }}>
			<Icon size={18} />
		</span>
	);
}

interface TraceRowProps {
	annotation: Annotation;
	selected: boolean;
	// Whether this is the list's one open row. The list holds it, so opening a
	// second row shuts the first.
	open: boolean;
	t: Translate;
	hasThread(threadId: string): boolean;
	onOpenChange(id: string, open: boolean): void;
	onSelect(id: string): void;
	onDelete(id: string): void;
	onOpenThread?(id: string): void;
}

function TraceRow({ annotation, selected, open, t, hasThread, onOpenChange, onSelect, onDelete, onOpenThread }: TraceRowProps) {
	const a = annotation;
	const contentRef = useRef<HTMLDivElement>(null);
	const swipeRef = useRef<SwipeState>(initSwipeState());
	const [swipe, setSwipe] = useState<SwipeState>(swipeRef.current);
	// A click is the tail of the drag that just ended, not a tap on the row.
	const draggedRef = useRef(false);

	const dispatch = useCallback(
		(input: SwipeInput, e?: React.PointerEvent) => {
			const out = stepSwipe(swipeRef.current, input);
			swipeRef.current = out.state;
			const el = contentRef.current;
			for (const c of out.commands) {
				switch (c.type) {
					case 'capture':
						el?.setPointerCapture(c.id);
						break;
					case 'releaseCapture':
						if (el?.hasPointerCapture(c.id)) el.releasePointerCapture(c.id);
						break;
					case 'preventDefault':
						e?.preventDefault();
						break;
					case 'suppressClick':
						draggedRef.current = true;
						break;
					case 'openChanged':
						onOpenChange(a.id, c.open);
						break;
				}
			}
			setSwipe(out.state);
		},
		[a.id, onOpenChange],
	);

	// The list shutting this row: another one opened, or a selection was made.
	useEffect(() => {
		if (!open && trackedOpen(swipeRef.current)) dispatch({ type: 'close' });
	}, [open, dispatch]);

	const text = typeof a.text === 'string' ? a.text : '';
	const comment = typeof a.comment === 'string' ? a.comment : '';
	const pageLabel = typeof a.pageLabel === 'string' ? a.pageLabel : '';
	// Not "does the mark carry an id": the conversation may have been deleted
	// while the mark stayed (reading/chat-marks.ts: markDoorThread). A button that
	// opens nothing is worse than no button.
	const door = markDoorThread(a, hasThread) !== null;
	const dragging = swipe.phase === 'dragging';

	return (
		<div
			role="option"
			aria-selected={selected}
			className="group relative overflow-hidden border-b border-border-subtle"
		>
			{/* The action the row slides off: only mounted once it is uncovered, so
			    a shut row has nothing under it to press by accident. Its width is
			    the row's travel, which swipe-action.ts owns. */}
			{actionVisible(swipe) && (
				<button
					type="button"
					className="absolute inset-y-0 right-0 flex cursor-pointer items-center justify-center border-0 bg-destructive text-[13px] font-medium text-destructive-foreground can-hover:hover:bg-destructive-hover active:bg-destructive-hover"
					style={{ width: SWIPE_ACTION_WIDTH }}
					title={t('reader.trace.confirmDelete')}
					onClick={(e) => {
						e.stopPropagation();
						onDelete(a.id);
					}}
				>
					{t('reader.trace.delete')}
				</button>
			)}

			<ListRow asChild density="comfortable" selected={selected}>
			<div
				ref={contentRef}
				className={cn(
					ITEM,
					selected ? ITEM_SELECTED : ITEM_REST,
					dragging ? 'transition-none' : 'transition-transform duration-200 ease-out',
				)}
				style={{ transform: `translateX(${swipe.offset}px)` }}
				onPointerDown={(e) => dispatch({ type: 'pointerdown', id: e.pointerId, x: e.clientX, y: e.clientY }, e)}
				onPointerMove={(e) => dispatch({ type: 'pointermove', id: e.pointerId, x: e.clientX, y: e.clientY }, e)}
				onPointerUp={(e) => dispatch({ type: 'pointerup', id: e.pointerId }, e)}
				onPointerCancel={(e) => dispatch({ type: 'pointercancel', id: e.pointerId }, e)}
				onClick={() => {
					const action = rowClickAction(trackedOpen(swipeRef.current), draggedRef.current);
					draggedRef.current = false;
					if (action === 'close') dispatch({ type: 'close' });
					else if (action === 'select') onSelect(a.id);
				}}
			>
				<div className="flex w-5 flex-none items-center justify-center pt-0.5">
					<TypeMark annotation={a} />
				</div>

				<div className="flex min-w-0 flex-1 flex-col gap-1">
					{text && <div className="line-clamp-2 leading-snug">{text}</div>}
					{comment && <div className="line-clamp-2 text-xs leading-snug text-muted-foreground">{comment}</div>}
					<div className="flex items-center gap-1.5">
						{pageLabel && <span className="text-meta text-faint-foreground">{t('reader.trace.page', { label: pageLabel })}</span>}
						{door && (
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								className="h-auto w-auto p-0.5 text-accent-line can-hover:hover:bg-accent-line/10"
								title={t('reader.trace.openThread')}
								aria-label={t('reader.trace.openThread')}
								onClick={(e) => {
									e.stopPropagation();
									onOpenThread?.(a.id);
								}}
							>
								<IconSparkle size={14} />
							</Button>
						)}
					</div>
				</div>

				{/* The mouse's way in. Dragging a list row sideways is not something a
				    desktop reader would think to try, so a hover-capable pointer gets
				    the same reveal on a click here; it uncovers the Delete rather than
				    deleting, so both devices pay the same two acts. */}
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					className="hidden flex-none p-0 text-faint-foreground opacity-0 transition-opacity can-hover:flex group-hover:opacity-100 focus-visible:opacity-100 can-hover:hover:bg-destructive/10 can-hover:hover:text-destructive"
					title={t('reader.trace.deleteMark')}
					aria-label={t('reader.trace.deleteMark')}
					aria-expanded={actionVisible(swipe)}
					onClick={(e) => {
						e.stopPropagation();
						dispatch({ type: 'open' });
					}}
				>
					<IconTrash size={14} />
				</Button>
			</div>
			</ListRow>
		</div>
	);
}

export default function TraceList({ annotations, selectedId, hasThread, onSelect, onDelete, onOpenThread }: TraceListProps) {
	const t = useT();
	const GROUP_TITLE = groupTitle(t);
	// The one row standing open. Opening another shuts it, so there is never more
	// than one Delete on screen.
	const [openId, setOpenId] = useState<string | null>(null);

	// A row only ever reports its own state, so a row shutting itself because
	// another one opened must not clear the new one.
	const onOpenChange = useCallback((id: string, open: boolean) => {
		setOpenId((cur) => (open ? id : cur === id ? null : cur));
	}, []);

	const handleSelect = useCallback(
		(id: string) => {
			setOpenId(null);
			onSelect(id);
		},
		[onSelect],
	);

	const handleDelete = useCallback(
		(id: string) => {
			setOpenId(null);
			onDelete(id);
		},
		[onDelete],
	);

	// Both the order and the split are reading/chat-marks.ts's, so this list and
	// the shell's flat copy of the same marks cannot end up disagreeing.
	const groups = traceGroups(annotations);

	return (
		<div className="h-full overflow-y-auto bg-background text-ui text-foreground select-none" role="listbox" aria-label={t('reader.trace.list')}>
			{groups.map((group) => (
				<div key={group.key} role="group" aria-labelledby={`trace-group-${group.key}`}>
					<div
						id={`trace-group-${group.key}`}
						className="px-3 pt-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
					>
						{GROUP_TITLE[group.key]}
					</div>
					{group.marks.map((a) => (
						<TraceRow
							key={a.id}
							annotation={a}
							selected={a.id === selectedId}
							open={a.id === openId}
							t={t}
							hasThread={hasThread}
							onOpenChange={onOpenChange}
							onSelect={handleSelect}
							onDelete={handleDelete}
							onOpenThread={onOpenThread}
						/>
					))}
				</div>
			))}
		</div>
	);
}
