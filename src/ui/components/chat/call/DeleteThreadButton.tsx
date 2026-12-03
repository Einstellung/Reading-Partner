// Delete control for a chat header (docs/03). Deleting a conversation is
// destructive and takes the mark it hangs on with it, so it is never one press:
// the trash icon opens an AlertDialog and the delete runs from the dialog's
// action. That replaces an inline two-step (press once to arm, again to
// confirm), which said the same thing with less of it on screen and nothing to
// read.
//
// Nothing hangs off focus here. The two-step had to grow a document-level
// pointerdown listener because WebKit does not focus a button when it is tapped
// and the arming state came undone on blur — docs/pitfall/67. Radix moves focus
// into the dialog and traps it there; dismissal is Escape, Cancel, or the
// action.

import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from '../../ui/alert-dialog';
import { useT } from '../../../../i18n';
import { Button } from '../../ui/button';
import { IconTrash } from '../../base/icons';

interface DeleteThreadButtonProps {
	onDelete(): void;
	conversation?: boolean;
	// In the reader's top bar, drawn like the bar's other icons.
	bar?: boolean;
}

export default function DeleteThreadButton({ onDelete, conversation = false, bar = false }: DeleteThreadButtonProps) {
	const t = useT();
	return (
		<AlertDialog>
			<AlertDialogTrigger asChild>
				<Button
					variant="ghost"
					size={conversation && !bar ? 'badge' : 'icon'}
					title={t('chat.call.deleteConversation')}
					aria-label={t('chat.call.deleteConversation')}
					className={bar
						? 'flex-none text-muted-foreground'
						: conversation
						? 'h-9 w-9 bg-background text-muted-foreground shadow-[0_2px_12px_rgb(0_0_0/0.05)] active:bg-muted'
						: 'h-6 w-6 text-neutral-400 can-hover:hover:bg-destructive/10 can-hover:hover:text-destructive'}
				>
					<IconTrash size={conversation || bar ? 18 : 15} />
				</Button>
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{t('chat.call.deleteTitle')}</AlertDialogTitle>
					<AlertDialogDescription>
						{t('chat.call.deleteDescription')}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>{t('shell.action.cancel')}</AlertDialogCancel>
					<AlertDialogAction variant="destructive" onClick={onDelete}>
						{t('shell.action.delete')}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
