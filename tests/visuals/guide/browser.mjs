// bun tests/visuals/guide/browser.mjs <isolated node_modules> <artifacts directory>
// Dependencies: playwright-core, d3@7.9.2, three@0.187.0, katex@0.17.0.
// Set VISUAL_GUIDE_CHROME to use a local Chrome/Chromium executable.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PRECHECK_THEMES, PRECHECK_WIDTHS } from "../../../src/visuals/contract/index.ts";
import { VISUAL_EXAMPLES } from "../../../src/visuals/guide/index.ts";

assert(process.argv[2] && process.argv[3], "Pass the dependency directory and artifact directory");
const dependencyDir = resolve(process.argv[2]);
const artifactDir = resolve(process.argv[3]);
await mkdir(artifactDir, { recursive: true });
const { chromium } = await import(pathToFileURL(join(dependencyDir, "playwright-core", "index.mjs")).href);

const bundleDir = await mkdtemp(join(artifactDir, "bundle-"));
const threeEntry = join(bundleDir, "three.mjs");
const precheckEntry = join(bundleDir, "precheck.mjs");
const fromVisuals = path => fileURLToPath(new URL("../../../src/visuals/" + path, import.meta.url));
const threeModule = join(dependencyDir, "three", "build", "three.module.js");
const orbitControls = join(dependencyDir, "three", "examples", "jsm", "controls", "OrbitControls.js");
await writeFile(threeEntry, `
  import * as THREE from ${JSON.stringify(threeModule)};
  import { OrbitControls } from ${JSON.stringify(orbitControls)};
  globalThis.THREE = { ...THREE, OrbitControls };
`);
await writeFile(precheckEntry, `
  import { assembleFrameDocument } from ${JSON.stringify(fromVisuals("frame/document.ts"))};
  import { livePrecheck } from ${JSON.stringify(fromVisuals("precheck/index.ts"))};
  window.checkGuideExample = (spec, assets) => livePrecheck({
    buildFrameDocument: (spec, view, session) => assembleFrameDocument(spec, view, session, assets),
  })(spec);
`);

async function bundle(entry, format = "iife") {
  const result = await Bun.build({ entrypoints: [entry], target: "browser", format, minify: true });
  assert(result.success, result.logs.join("\n"));
  return result.outputs[0].text();
}

const [threeScript, runtime, precheck] = await Promise.all([
  bundle(threeEntry),
  bundle(fromVisuals("frame/runtime.ts")),
  bundle(precheckEntry, "esm"),
]).finally(async () => {
  await unlink(threeEntry);
  await unlink(precheckEntry);
  await rmdir(bundleDir);
});
const scripts = {
  d3: await readFile(join(dependencyDir, "d3", "dist", "d3.min.js"), "utf8"),
  three: threeScript,
  katex: await readFile(join(dependencyDir, "katex", "dist", "katex.min.js"), "utf8"),
};

const themes = {
  light: { bg: "#fbfaf6", fg: "#211f1b", muted: "#57514a", line: "#b7afa2", accent: "#17548a" },
  dark: { bg: "#1b1d22", fg: "#f3eee6", muted: "#b5afa7", line: "#666975", accent: "#9ccfff" },
};
const fixtures = [
  { file: "shear", chart: "svg" },
  { file: "attention", chart: "table" },
  { file: "cube", chart: "canvas" },
];

function viewport(width, theme, height = Math.max(240, Math.min(480, width * 10 / 16))) {
  return { width, height, theme, colors: themes[theme], pixelRatio: 1, reducedMotion: theme === "dark" };
}

function installHost(data, view) {
  const root = document.getElementById("root");
  const libs = { d3: window.d3, THREE: window.THREE, katex: window.katex };
  window.badBuffers = 0;
  for (const method of ["bufferData", "bufferSubData"]) {
    const original = WebGL2RenderingContext.prototype[method];
    WebGL2RenderingContext.prototype[method] = function (...args) {
      for (const value of args) {
        if (value instanceof Float32Array && !value.every(Number.isFinite)) window.badBuffers++;
      }
      return original.apply(this, args);
    };
  }
  function setTheme(viewport) {
    for (const [name, color] of Object.entries(viewport.colors)) root.style.setProperty("--viz-" + name, color);
    root.style.colorScheme = viewport.theme;
  }
  setTheme(view);
  window.remount = () => { window.hooks = window.mount({ root, data, libs, viewport: view }); };
  window.resizeVisual = next => { setTheme(next); window.hooks.resize(next); };
  window.remount();
}

function script(code) {
  return "<script>" + code.replace(/<\/script/gi, "<\\/script") + "</script>";
}

function documentFor(spec, view) {
  return '<!doctype html><meta charset="utf-8">'
    + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'">'
    + '<style>html,body {margin:0} #root {min-height:100vh; background:var(--viz-bg)}</style>'
    + '<main id="root"></main>'
    + spec.libraries.map(library => script(scripts[library])).join("")
    + script(spec.code + "\n(" + installHost.toString() + ")(" + JSON.stringify(spec.data) + "," + JSON.stringify(view) + ");");
}

async function validateLayout(frame, view) {
  const issues = await frame.evaluate(({ width, height }) => {
    const issues = [];
    const root = document.getElementById("root");
    function check(rect, description) {
      if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) issues.push("nonfinite: " + description);
      if (rect.left < 15.75 || rect.top < 15.75 || rect.right > width - 15.75 || rect.bottom > height - 15.75) {
        issues.push("outside safe area: " + description + " " + JSON.stringify(rect));
      }
    }
    const textBoxes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      const value = node.textContent.trim();
      if (!value || parent.closest("style, script, option")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = parent instanceof SVGElement ? [parent.getBoundingClientRect()] : [...range.getClientRects()];
      for (const rect of rects.filter(rect => rect.width > 0 && rect.height > 0)) {
        check(rect, value);
        textBoxes.push({ rect, value });
        if (parseFloat(getComputedStyle(parent).fontSize) < 14) issues.push("small text: " + value);
      }
    }
    for (const [index, a] of textBoxes.entries()) {
      for (const b of textBoxes.slice(index + 1)) {
        if (Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left) > 1
          && Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top) > 1) {
          issues.push("overlapping text: " + a.value + ", " + b.value);
        }
      }
    }
    for (const el of root.querySelectorAll("svg, canvas, table, input, select")) check(el.getBoundingClientRect(), el.tagName);
    for (const control of root.querySelectorAll("input, select")) {
      const box = control.getBoundingClientRect();
      if (box.height < 44 || box.width < 44 || !control.labels.length) issues.push("unlabeled or undersized control");
    }
    if (/(NaN|Infinity|undefined)/.test(root.innerHTML) || window.badBuffers) issues.push("nonfinite visual value");
    return issues;
  }, view);
  assert.deepEqual(issues, []);
}

async function verifyShear(frame, t) {
  const issues = await frame.evaluate(t => {
    const original = [...document.querySelectorAll("svg g:nth-of-type(1) line")];
    const active = [...document.querySelectorAll("svg g:nth-of-type(2) line")];
    const originY = document.querySelector("svg").viewBox.baseVal.height / 2;
    const issues = [];
    for (const [index, reference] of original.entries()) {
      for (const axis of ["1", "2"]) {
        const x = Number(reference.getAttribute("x" + axis));
        const y = Number(reference.getAttribute("y" + axis));
        const movedX = Number(active[index].getAttribute("x" + axis));
        const movedY = Number(active[index].getAttribute("y" + axis));
        if (Math.abs(movedX - (x + t * (originY - y))) > 0.0001 || movedY !== y) {
          issues.push("incorrect shear on line " + index);
        }
      }
    }
    if (original.length !== 10 || original.length !== active.length) issues.push("missing grid lines");
    return issues;
  }, t);
  assert.deepEqual(issues, []);
}

async function plotScreenshot(page, frame, selector, reference) {
  await frame.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const clip = await frame.locator(selector).boundingBox();
  assert(clip && clip.width > 0 && clip.height > 0, "Empty chart box");
  const png = await page.screenshot({ clip });
  const { painted, delta } = await page.evaluate(async ({ current, reference }) => {
    async function decode(base64) {
      const image = new Image();
      image.src = "data:image/png;base64," + base64;
      await image.decode();
      const probe = document.createElement("canvas");
      probe.width = image.width;
      probe.height = image.height;
      const ctx = probe.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, image.width, image.height).data;
    }
    const pixels = await decode(current);
    const previous = reference && await decode(reference);
    let painted = 0;
    let delta = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] !== pixels[0] || pixels[i + 1] !== pixels[1] || pixels[i + 2] !== pixels[2]) painted++;
      if (previous) {
        delta = Math.max(delta, Math.abs(pixels[i] - previous[i]),
          Math.abs(pixels[i + 1] - previous[i + 1]), Math.abs(pixels[i + 2] - previous[i + 2]));
      }
    }
    return { painted, delta };
  }, { current: png.toString("base64"), reference: reference?.png.toString("base64") });
  assert(painted > 40, "Only " + painted + " pixels differ from the background");
  return { png, painted, delta };
}

async function checkRestored(page, frame, chart, reference, action) {
  const restored = await plotScreenshot(page, frame, chart, reference);
  // Chromium can round composited colors by one RGB code value after repaint.
  assert(restored.delta <= 1, action + " changed plot pixels (max channel delta " + restored.delta + ")");
}

function fingerprint(frame) {
  return frame.locator("#root").evaluate(root => root.innerHTML + root.querySelector("input, select").value);
}

async function dragRange(page, control, forward) {
  const box = await control.boundingBox();
  assert(box, "Missing range control");
  const y = box.y + box.height / 2;
  const left = box.x + 8;
  const right = box.x + box.width - 8;
  await page.mouse.move(forward ? left : right, y);
  await page.mouse.down();
  await page.mouse.move(forward ? right + 12 : left - 12, y, { steps: 10 });
  await page.mouse.up();
}

async function checkExamplesThroughPrecheck(browser) {
  const assets = { runtime, libraries: Object.fromEntries(Object.entries(scripts).map(([name, js]) => [name, { js }])) };
  const page = await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 1 });
  try {
    await page.addScriptTag({ content: precheck, type: "module" });
    await page.waitForFunction(() => typeof window.checkGuideExample === "function");
    for (const [index, { name, spec }] of VISUAL_EXAMPLES.entries()) {
      const { snapshot, ...result } = await page.evaluate(async ({ spec, assets }) => {
        const { snapshot, ...result } = await window.checkGuideExample(spec, assets);
        return { ...result, snapshot: snapshot && { ...snapshot, bytes: Array.from(snapshot.bytes) } };
      }, { spec, assets });
      assert.deepEqual(result, { ok: true, issues: [] }, name);
      assert.deepEqual([snapshot.width, snapshot.height], [680, 425], name + " placeholder size");
      assert.equal(await page.locator("iframe").count(), 0);
      if (fixtures[index].chart === "canvas") {
        const painted = await page.evaluate(async bytes => {
          const image = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: "image/png" }));
          const canvas = new OffscreenCanvas(image.width, image.height);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(image, 0, 0);
          image.close();
          const { data } = ctx.getImageData(16, 44, 648, 285);
          let painted = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 1] - data[i] > 20 && data[i + 2] - data[i] > 20) painted++;
          }
          return painted;
        }, snapshot.bytes);
        assert(painted > 40, "The placeholder lost the teal WebGL lines");
      }
      await writeFile(join(artifactDir, fixtures[index].file + "-precheck.png"), Uint8Array.from(snapshot.bytes));
      console.log(name, "passed live precheck");
    }
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.VISUAL_GUIDE_CHROME,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  await checkExamplesThroughPrecheck(browser);
  for (const [index, { spec }] of VISUAL_EXAMPLES.entries()) {
    const { file, chart } = fixtures[index];
    for (const width of PRECHECK_WIDTHS) {
      for (const theme of PRECHECK_THEMES) {
        const view = viewport(width, theme);
        const prefix = join(artifactDir, [file, width, theme].join("-"));
        const page = await browser.newPage({ viewport: { width, height: view.height }, reducedMotion: view.reducedMotion ? "reduce" : "no-preference" });
        page.setDefaultTimeout(20000);
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        page.on("console", message => {
          if (message.type() === "error") errors.push(message.text());
        });
        try {
          await page.setContent('<style>body{margin:0}iframe{display:block;border:0;width:100vw;height:100vh}</style>'
            + '<iframe sandbox="allow-scripts"></iframe>');
          await page.locator("iframe").evaluate((iframe, html) => { iframe.srcdoc = html; }, documentFor(spec, view));
          const frame = page.frames().find(frame => frame.parentFrame());
          assert(frame, "Missing visual iframe");
          await frame.waitForFunction(() => Boolean(window.hooks));
          await validateLayout(frame, view);
          if (file === "attention") {
            assert.equal(await frame.locator(".attention-title").textContent(), "小猫追球 · 示例");
            assert.deepEqual(await frame.locator("tbody td").allTextContents(),
              ["40.1%", "40.1%", "19.8%", "24.8%", "50.3%", "24.8%", "19.8%", "40.1%", "40.1%"]);
          }
          const initial = await plotScreenshot(page, frame, chart);
          const initialMarkup = await fingerprint(frame);
          await page.screenshot({ path: prefix + "-initial.png" });
          for (const t of [0, 0.25, 0.5, 0.75, 1]) {
            await frame.evaluate(t => window.hooks.seek(t), t);
            await validateLayout(frame, view);
            if (file === "shear") await verifyShear(frame, t);
            if (file === "attention") {
              assert.equal(await frame.locator("tbody tr[aria-current=true] th").textContent(),
                ["小猫", "追", "球"][Math.round(t * 2)]);
            }
          }
          const end = await plotScreenshot(page, frame, chart, initial);
          assert(end.delta > 8, "The chart did not visibly change at the extreme");
          const endMarkup = await fingerprint(frame);
          await page.screenshot({ path: prefix + "-end.png" });

          await frame.evaluate(() => window.hooks.seek(0));
          await checkRestored(page, frame, chart, initial, "seek(0)");
          assert.equal(await fingerprint(frame), initialMarkup);
          const control = frame.locator("input, select");
          await control.focus();
          await control.press("End");
          assert(await control.evaluate(element => document.activeElement === element), "Redraw discarded focus");
          await checkRestored(page, frame, chart, end, "Keyboard end");
          assert.equal(await fingerprint(frame), endMarkup);
          await control.press("Home");
          await checkRestored(page, frame, chart, initial, "Keyboard home");
          assert.equal(await fingerprint(frame), initialMarkup);
          if (file === "attention") {
            await control.selectOption("1");
            assert.equal(await frame.locator("tbody tr[aria-current=true] th").textContent(), "追");
            await control.selectOption("0");
            await checkRestored(page, frame, chart, initial, "Choosing the initial query");
          } else {
            await dragRange(page, control, true);
            await checkRestored(page, frame, chart, end, "Dragging to the end");
            assert.equal(await fingerprint(frame), endMarkup);
            await dragRange(page, control, false);
            await checkRestored(page, frame, chart, initial, "Dragging to the start");
            assert.equal(await fingerprint(frame), initialMarkup);
          }

          const resized = viewport(width === 320 ? 680 : 320, theme === "light" ? "dark" : "light", width === 320 ? 240 : 480);
          await page.setViewportSize({ width: resized.width, height: resized.height });
          await frame.evaluate(view => window.resizeVisual(view), resized);
          await validateLayout(frame, resized);
          await plotScreenshot(page, frame, chart);
          await page.setViewportSize({ width, height: view.height });
          await frame.evaluate(view => window.resizeVisual(view), view);
          await checkRestored(page, frame, chart, initial, "Resizing back");

          await frame.evaluate(() => window.hooks.dispose());
          assert.equal(await frame.locator("#root > *").count(), 0);
          await frame.evaluate(() => window.remount());
          await checkRestored(page, frame, chart, initial, "Remount");
          assert.equal(await fingerprint(frame), initialMarkup);
          await frame.evaluate(() => window.hooks.dispose());
          console.log(file, width, theme, "painted pixels", initial.painted, "→", end.painted);
        } finally {
          await page.close();
          assert.deepEqual(errors, []);
        }
      }
    }
  }
} finally {
  await browser.close();
}
