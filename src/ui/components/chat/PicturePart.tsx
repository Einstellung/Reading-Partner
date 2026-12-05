// A picture the companion drew (src/pictures), in the reply it belongs to.
//
// Derived from the draw_picture receipt (chatParts.ts) and drawn from the
// picture's record, which the drawing settles a minute later: a quiet panel
// with the caption while it is drawn, the picture at the chat's width once it
// is here, one line and a retry when it failed. Tapping the picture opens it
// large.

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { cn } from '../lib/utils';
import { pictureView, pictureWatch, type PictureWatch } from '../../../pictures/watch';
import { useT } from '../../../i18n';
import { receiptText } from './ReceiptPart';

export function PicturePart({
	pictureId,
	caption,
	size,
	// The device's watch unless a test hands one in.
	watch = pictureWatch(),
}: {
	pictureId: string;
	caption: string;
	size: 'sm' | 'lg';
	watch?: PictureWatch;
}) {
	const t = useT();
	const [open, setOpen] = useState(false);
	useEffect(() => watch.want(pictureId), [watch, pictureId]);
	const snap = useSyncExternalStore(watch.subscribe, () => watch.snapshot(pictureId));
	const view = pictureView(snap, Date.now());
	const text = receiptText(size);
	const captionLine = caption ? <div className={cn('text-muted-foreground', text)}>{caption}</div> : null;

	if (view.state === 'done') {
		return (
			<figure className="m-0 flex w-full flex-col gap-1.5">
				<button
					type="button"
					aria-label={t('chat.picture.open')}
					onClick={() => setOpen(true)}
					className="block w-full cursor-zoom-in overflow-hidden rounded-[14px] border border-border-soft bg-muted p-0"
				>
					<img src={view.src} alt={caption} className="block h-auto w-full" draggable={false} />
				</button>
				{caption && <figcaption className={cn('text-muted-foreground', text)}>{caption}</figcaption>}
				<Dialog open={open} onOpenChange={setOpen}>
					<DialogContent className="w-auto max-w-[min(96vw,1400px)] gap-2 border-0 bg-transparent p-0 shadow-none sm:max-w-[min(96vw,1400px)]">
						<DialogTitle className="sr-only">{caption || t('chat.picture.open')}</DialogTitle>
						<img
							src={view.src}
							alt={caption}
							className="block max-h-[85dvh] w-auto max-w-full rounded-[14px] object-contain"
							onClick={() => setOpen(false)}
						/>
					</DialogContent>
				</Dialog>
			</figure>
		);
	}

	const line =
		view.state === 'failed'
			? t('chat.picture.failed')
			: view.state === 'missing'
				? t('chat.picture.missing')
				: t('chat.picture.drawing');
	return (
		<div
			className="flex aspect-[3/2] w-full flex-col justify-end gap-1 rounded-[14px] border border-border-soft bg-muted px-4 py-3"
			aria-busy={view.state === 'pending'}
		>
			{captionLine}
			<div className={cn('flex items-baseline gap-3', text, view.state === 'failed' ? 'text-destructive' : 'text-faint-foreground')}>
				<span>{line}</span>
				{view.state === 'failed' && (
					<Button
						variant="link"
						size="link"
						onClick={() => watch.retry(pictureId)}
						className={cn('font-normal text-muted-foreground underline underline-offset-2', text)}
					>
						{t('chat.picture.retry')}
					</Button>
				)}
			</div>
		</div>
	);
}
