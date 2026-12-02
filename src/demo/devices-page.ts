// The device preview page's drawing (docs/platform/726, "设备预览"); the
// arithmetic is in devices.ts. Every frame is created once and only ever moved
// with absolute positions and transforms: re-parenting an iframe reloads it,
// and each frame is a running copy of the app.
import { DEVICES, chromeOf, fitOne, frameSrc, outerSize, packRows, readLayout, targetBase } from "./devices";

const GAP = 28;
const LABEL = 26;
const PAD = 20;

const header = document.getElementById("bar") as HTMLElement;
const stage = document.getElementById("stage") as HTMLElement;
const switcher = document.getElementById("switch") as HTMLElement;
const targetNote = document.getElementById("target") as HTMLElement;

const search = window.location.search;
const origin = window.location.origin;
let layout = readLayout(search);

targetNote.textContent = targetBase(search, origin).replace(/\/$/, "");

const cards = DEVICES.map((d) => {
  const c = chromeOf(d.kind);
  const outer = outerSize(d);

  const card = document.createElement("div");
  card.className = "card";
  const label = document.createElement("div");
  label.className = "label";
  label.textContent = `${d.label} · ${d.width} × ${d.height}`;
  const box = document.createElement("div");
  box.className = "box";
  const device = document.createElement("div");
  device.className = `device ${d.kind}`;
  device.style.width = `${outer.w}px`;
  device.style.height = `${outer.h}px`;
  device.style.borderRadius = `${c.radius}px`;
  device.style.padding = `${c.top}px ${c.side}px ${c.side}px`;
  if (d.kind === "desktop") {
    const lights = document.createElement("div");
    lights.className = "lights";
    lights.append(document.createElement("i"), document.createElement("i"), document.createElement("i"));
    device.append(lights);
  }
  const frame = document.createElement("iframe");
  frame.title = d.label;
  frame.src = frameSrc(d, search, origin);
  frame.width = String(d.width);
  frame.height = String(d.height);
  frame.style.borderRadius = `${c.screenRadius}px`;
  device.append(frame);
  box.append(device);
  card.append(label, box);
  stage.append(card);
  return { d, outer, card, box, device };
});

function place(i: number, x: number, y: number, scale: number, visible: boolean): void {
  const { outer, card, box, device } = cards[i];
  card.style.left = `${x}px`;
  card.style.top = `${y}px`;
  card.style.visibility = visible ? "visible" : "hidden";
  card.style.pointerEvents = visible ? "auto" : "none";
  box.style.width = `${outer.w * scale}px`;
  box.style.height = `${outer.h * scale}px`;
  device.style.transform = `scale(${scale})`;
}

function draw(): void {
  const avail = {
    w: window.innerWidth - 2 * PAD,
    h: window.innerHeight - header.offsetHeight - 2 * PAD,
  };
  if (layout === "all") {
    const sizes = cards.map((c) => c.outer);
    const { rows, scale } = packRows(sizes, avail, GAP, LABEL);
    const heights = rows.map((row) => LABEL + Math.max(...row.map((i) => sizes[i].h)) * scale);
    const total = heights.reduce((s, h) => s + h, 0) + GAP * (rows.length - 1);
    let y = PAD + Math.max(0, (avail.h - total) / 2);
    rows.forEach((row, r) => {
      const width = row.reduce((s, i) => s + sizes[i].w * scale, 0) + GAP * (row.length - 1);
      let x = PAD + Math.max(0, (avail.w - width) / 2);
      for (const i of row) {
        place(i, x, y, scale, true);
        x += sizes[i].w * scale + GAP;
      }
      y += heights[r] + GAP;
    });
  } else {
    cards.forEach((c, i) => {
      const scale = fitOne(c.outer, avail, LABEL);
      const x = PAD + Math.max(0, (avail.w - c.outer.w * scale) / 2);
      const y = PAD + Math.max(0, (avail.h - LABEL - c.outer.h * scale) / 2);
      place(i, x, y, scale, c.d.id === layout);
    });
  }
  for (const b of Array.from(switcher.querySelectorAll("button"))) {
    b.setAttribute("aria-pressed", String(b.dataset.layout === layout));
  }
}

function choose(next: string): void {
  layout = next;
  const url = new URL(window.location.href);
  if (next === "all") url.searchParams.delete("layout");
  else url.searchParams.set("layout", next);
  history.replaceState(null, "", url);
  draw();
}

for (const [id, text] of [["all", "All"], ...DEVICES.map((d) => [d.id, d.label])]) {
  const b = document.createElement("button");
  b.type = "button";
  b.dataset.layout = id;
  b.textContent = text;
  b.addEventListener("click", () => choose(id));
  switcher.append(b);
}

window.addEventListener("resize", draw);
draw();
