// Which transcript updates end the initial scroll placement.

import { expect, test } from "bun:test";
import { conversationChanged, userSentMessage } from "../../../../src/ui/components/chat/list-change";
import type { ThreadMessage } from "../../../../src/ui/components/chat/types";

let clock = 100;
const user = (text: string): ThreadMessage => ({ role: "user", text, ts: clock++ }) as ThreadMessage;
const ai = (text: string): ThreadMessage => ({ role: "ai", text, ts: 2 }) as ThreadMessage;
const snapshot = (rows: ThreadMessage[]) => ({ key: "k", rows });

test("the first render or change of thread opens on its history", () => {
	const rows = [user("a"), ai("b")];
	expect(conversationChanged(null, "k", rows)).toBe(false);
	expect(conversationChanged(snapshot(rows), "other", [user("c")])).toBe(false);
});

test("a render with the same rows leaves the opening alone", () => {
	const rows = [user("a"), ai("b")];
	expect(conversationChanged(snapshot(rows), "k", [...rows])).toBe(false);
});

test("a reply streaming into the last row and a new card both end the opening", () => {
	const rows = [user("a"), ai("b")];
	expect(conversationChanged(snapshot(rows), "k", [rows[0], ai("bc")])).toBe(true);
	expect(conversationChanged(snapshot(rows), "k", [...rows, ai("card")])).toBe(true);
});

test("sending ends the opening in empty and populated conversations", () => {
	const rows = [user("a"), ai("b")];
	const sent = user("typed");
	expect(conversationChanged(snapshot([]), "k", [sent])).toBe(true);
	expect(conversationChanged(snapshot(rows), "k", [...rows, sent, ai("")])).toBe(true);
	// A send can replace the failed row instead of appending after it.
	expect(conversationChanged(snapshot(rows), "k", [rows[0], sent, ai("")])).toBe(true);
});

test("patching a queued message when its turn starts is a change", () => {
	const queued = { ...user("q"), queued: true } as ThreadMessage;
	const rows = [user("a"), ai("b"), queued];
	const next = [rows[0], rows[1], { ...queued, queued: false } as ThreadMessage, ai("")];
	expect(conversationChanged(snapshot(rows), "k", next)).toBe(true);
});

test("live and settled speech end the opening, including a reply after an unanswered message", () => {
	const rows = [user("a"), ai("b")];
	const partial: ThreadMessage = { ...user("spe"), id: "spoken", voice: true, voicePreview: true };
	const settled: ThreadMessage = { ...partial, text: "speech", voicePreview: undefined };
	const spokenReply: ThreadMessage = { ...ai("sh"), id: "reply", voice: true, voicePreview: true };
	expect(conversationChanged(snapshot([]), "k", [partial])).toBe(true);
	expect(conversationChanged(snapshot(rows), "k", [...rows, partial])).toBe(true);
	expect(conversationChanged(snapshot([...rows, partial]), "k", [...rows, settled])).toBe(true);
	const awaiting = [...rows, user("awaiting")];
	expect(conversationChanged(snapshot(awaiting), "k", [...awaiting, spokenReply])).toBe(true);
});

test("the first answer to the turn the reader reopened still counts as opening", () => {
	const rows = [user("a"), ai("b"), user("c")];
	const shown = [rows[0], rows[1], { ...rows[2] }, ai("thinking")];
	expect(conversationChanged(snapshot(rows), "k", shown)).toBe(false);
});

test("rows added after an answered line, or after a queued one, end the opening", () => {
	const answered = [user("a"), ai("b")];
	expect(conversationChanged(snapshot(answered), "k", [...answered, ai("c")])).toBe(true);
	const queued = [user("a"), ai("b"), { ...user("c"), queued: true } as ThreadMessage];
	expect(conversationChanged(snapshot(queued), "k", [...queued, ai("d")])).toBe(true);
});

test("an answer that also rewrites a row above it ends the opening", () => {
	const rows = [user("a"), ai("b"), user("c")];
	expect(conversationChanged(snapshot(rows), "k", [rows[0], { ...rows[1], ts: 9 }, rows[2], ai("d")])).toBe(true);
});

test("userSentMessage detects newly sent non-voice user messages on the same thread", () => {
	const rows = [user("a"), ai("b")];
	const sent = user("typed");
	expect(userSentMessage(null, "k", [sent])).toBe(false);
	expect(userSentMessage(snapshot(rows), "other", [...rows, sent])).toBe(false);
	expect(userSentMessage(snapshot([]), "k", [sent])).toBe(true);
	expect(userSentMessage(snapshot(rows), "k", [...rows, sent, ai("")])).toBe(true);
	expect(userSentMessage(snapshot(rows), "k", [rows[0], sent, ai("")])).toBe(true);

	// Streaming AI edits, queued flag patches with same ts, and voice transcripts do not count as sent.
	expect(userSentMessage(snapshot(rows), "k", [rows[0], ai("b2")])).toBe(false);
	const queued = { ...user("q"), queued: true } as ThreadMessage;
	expect(userSentMessage(snapshot([...rows, queued]), "k", [...rows, { ...queued, queued: false } as ThreadMessage])).toBe(false);
	const voiceRow: ThreadMessage = { ...user("voice"), id: "v1", voice: true };
	expect(userSentMessage(snapshot(rows), "k", [...rows, voiceRow])).toBe(false);
});
