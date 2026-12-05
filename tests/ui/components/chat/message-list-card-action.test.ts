import { afterEach, expect, test } from 'bun:test';
import { createElement } from 'react';
import type { CardActionHandler, CardRegistry } from '../../../../src/ui/components/chat/chatParts';
import type { ThreadMessage } from '../../../../src/ui/components/chat/types';
import { useDom } from '../../../support/dom';

const { cleanup, fireEvent, render } = await useDom();
afterEach(cleanup);

const { CardRegistryContext } = await import('../../../../src/ui/components/chat/cardRegistryContext');
const { MessageList } = await import('../../../../src/ui/components/chat/MessageList');
const { CARD_REGISTRY } = await import('../../../../src/ui/components/cardRegistry');

test('settled cards keep their render and dispatch through the current host', () => {
	let renders = 0;
	const action = { kind: 'mutate', op: 'accept' } as const;
	const registry: CardRegistry = {
		...CARD_REGISTRY,
		'topic-proposal': ({ dispatch }) => {
			renders++;
			return createElement('button', { onClick: () => dispatch(action) }, 'Accept topic');
		},
	};
	const card: ThreadMessage = {
		role: 'ai', text: '', ts: 1, parts: [{
			type: 'card', id: 'topic',
			card: { kind: 'topic-proposal', threadId: 'thread', topic: { newName: 'Example' }, meaning: '', phase: 'draft' },
		}],
	};
	const oldActions: unknown[] = [];
	const newActions: unknown[] = [];
	const list = (onCardAction: CardActionHandler, text: string) => createElement(
		CardRegistryContext.Provider,
		{ value: registry },
		createElement(MessageList, {
			messages: [card, { role: 'user', text, ts: 2 }],
			onCardAction,
		}),
	);
	const screen = render(list((id, gesture) => oldActions.push([id, gesture]), 'First'));
	const rendered = renders;
	screen.rerender(list((id, gesture) => newActions.push([id, gesture]), 'Second'));
	expect(renders).toBe(rendered);
	fireEvent.click(screen.getByRole('button', { name: 'Accept topic' }));
	expect(oldActions).toEqual([]);
	expect(newActions).toEqual([['topic', action]]);
});
