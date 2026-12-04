// Following a conversation's view (legion/durable/follow-view.ts): a turn's
// end is drawn from the view as it stands when the turn settled, not from the
// frame the listener was still busy with (docs/pitfall/1002).

import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai/providers/faux";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { followActiveView, type ActiveView } from "../../../src/legion/durable/follow-view";
import { startTurn } from "../../../src/legion/durable/turn";
import { deferred, openTestRuntime, readerTurn } from "./support/runtime";

const ANSWER = "The moon pulls the water toward it.";

test("end() hands over the view that changed while a call was still running", async () => {
  const t = await openTestRuntime({
    root: mkdtempSync(join(tmpdir(), "follow-view-")),
    tokensPerSecond: 200,
    responses: [fauxAssistantMessage(fauxText(ANSWER))],
  });
  const turn = await startTurn(t.runtime, readerTurn(t, "Why tides?", 1000), ctx);
  const gate = deferred();
  const seen: ActiveView[] = [];
  const following = await followActiveView(
    turn.conversation,
    async (value) => {
      seen.push(value);
      // The first frame after the opening view holds the listener until the turn is over.
      if (seen.length === 2) await gate.promise;
    },
    ctx,
  );
  expect((await turn.settled)?.status).toBe("done");
  expect(seen).toHaveLength(2);
  expect(JSON.stringify(seen[1]!.entries)).not.toContain(ANSWER);
  const ended = following.end();
  gate.resolve();
  await ended;
  expect(JSON.stringify(seen[seen.length - 1]!.entries)).toContain(ANSWER);
  await t.runtime.close(ctx);
});

test("stop() drops what changed after the call that is running", async () => {
  const t = await openTestRuntime({
    root: mkdtempSync(join(tmpdir(), "follow-view-")),
    tokensPerSecond: 200,
    responses: [fauxAssistantMessage(fauxText(ANSWER))],
  });
  const turn = await startTurn(t.runtime, readerTurn(t, "Why tides?", 1000), ctx);
  const gate = deferred();
  const seen: ActiveView[] = [];
  const following = await followActiveView(
    turn.conversation,
    async (value) => {
      seen.push(value);
      if (seen.length === 2) await gate.promise;
    },
    ctx,
  );
  await turn.settled;
  following.stop();
  gate.resolve();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(seen).toHaveLength(2);
  await t.runtime.close(ctx);
});
