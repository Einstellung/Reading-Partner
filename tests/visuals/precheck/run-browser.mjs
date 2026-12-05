// PLAYWRIGHT_MODULE and CHROME_HEADLESS_SHELL can point at local installations.
// Run with: node tests/visuals/precheck/run-browser.mjs <scratch-dir>
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scratchArg = process.argv[2];
assert.ok(scratchArg, "Pass a scratch directory for the browser bundle and PNG");
const scratch = resolve(scratchArg);
await mkdir(scratch, { recursive: true });
process.env.TMPDIR = scratch;

const entry = fileURLToPath(new URL("./browser-page.ts", import.meta.url));
const bundle = join(scratch, "precheck-browser.js");
execFileSync("bun", ["build", entry, "--outfile", bundle], { stdio: "inherit" });

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const server = await chromium.launchServer({
  executablePath: process.env.CHROME_HEADLESS_SHELL,
  headless: true,
  timeout: 10000,
});
console.log("Chromium PID", server.process().pid);

try {
  const browser = await chromium.connect(server.wsEndpoint(), { timeout: 10000 });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1, viewport: { width: 900, height: 600 } });
    const url = "http://127.0.0.1:5212/";
    await page.route(url, (route) => route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Visual precheck harness</title>",
    }));
    await page.goto(url);
    await page.addScriptTag({ path: bundle, type: "module" });
    const run = await page.evaluate(() => window.runBrowserPrecheck());
    const { trace, snapshot, elapsedMs, remainingFrames, ...result } = run;

    assert.deepEqual(result, { ok: true, issues: [] });
    assert.equal(remainingFrames, 0);
    assert.ok(elapsedMs < 6000);
    assert.ok(snapshot);
    assert.deepEqual([snapshot.width, snapshot.height], [680, 425]);
    const png = Buffer.from(snapshot.bytes);
    assert.deepEqual(Array.from(png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [680, 425]);
    const [background, fill, beyondFirstBar] = await page.evaluate(async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: "image/png" }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return [0, 40, 130].map((x) => Array.from(ctx.getImageData(x, 74, 1, 1).data));
    }, snapshot.bytes);
    assert.notDeepEqual(fill, background);
    assert.deepEqual(beyondFirstBar, background);

    const mounts = trace.filter(({ phase }) => phase === "init");
    assert.deepEqual(mounts.map(({ detail }) => [detail.width, detail.height, detail.theme]).sort(), [
      [320, 240, "dark"], [320, 240, "light"], [680, 425, "dark"], [680, 425, "light"],
    ]);
    const captures = trace.filter(({ phase }) => phase === "capture");
    assert.equal(captures.length, 1);
    const [capture] = captures;
    assert.equal(capture.session, mounts.find(({ detail }) => detail.width === 680 && detail.theme === "light").session);
    assert.equal(capture, trace.find(({ session, phase }) => session === capture.session && phase !== "init"));
    assert.equal(capture.detail.progress, 0);
    assert.equal(capture.detail.value, 50);

    const frameResults = mounts.map(({ session, origin, detail, hostBox }) => {
      assert.equal(origin, "null");
      assert.equal(hostBox.width, detail.width);
      assert.equal(hostBox.height, detail.height);
      assert.equal(hostBox.opacity, "0");
      assert.ok(hostBox.y < 0 && hostBox.y + hostBox.height <= 1);
      const events = trace.filter((event) => event.session === session);
      const seeks = events.filter(({ phase }) => phase === "seek").map(({ detail }) => detail);
      assert.deepEqual(seeks, [0, 0.125, 0.25, 0.5, 0.75, 0.875, 1, 0]);
      const inputs = events.filter(({ phase }) => phase === "input").map(({ detail }) => detail);
      assert.deepEqual([...inputs].sort((a, b) => a - b), [0, 100]);
      const measures = events.filter(({ phase }) => phase === "measure").map(({ detail }) => detail);
      let ticks = detail.renderTicks;
      for (const measure of measures) {
        assert.ok(measure.renderTicks >= ticks + 2);
        assert.equal(measure.barWidth, 50 + measure.progress * 100 + measure.value);
        ticks = measure.renderTicks;
      }
      assert.equal(measures.length, 10);
      assert.equal(events[events.length - 1].phase, "dispose");
      return { ...detail, renderTicks: ticks, measures: measures.length, seeks, inputs };
    });

    const screenshot = join(scratch, "first-frame-680-light.png");
    await writeFile(screenshot, png);
    console.log(JSON.stringify({
      chromium: browser.version(), elapsedMs: Math.round(elapsedMs), frames: frameResults,
      remainingFrames, snapshot: { width: snapshot.width, height: snapshot.height, bytes: png.length, path: screenshot },
    }, null, 2));
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
