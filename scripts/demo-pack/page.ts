// The pack's HTML: the comparison view as an inert <template>, the config, the
// gzip+base64 payloads and the runtime. The look follows the comparison page the
// user was sent (quiet light page, iPad and iPhone in thin dark bezels).

import type { PackConfig } from "./runtime/config";
import { DEVICES } from "./runtime/urls";

export interface PageInput {
  config: PackConfig;
  intro: string;
  foot: string;
  /** base64 of the gzipped shared-files container. */
  files: string;
  /** base64 of each side's gzipped container, in side order. */
  sides: string[];
  /** The bundled runtime (an IIFE). */
  runtime: string;
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** JSON safe inside a <script> element. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

const { tablet, phone } = DEVICES;

const STYLE = `
  :root { --s: 0.56; --ink:#1d211e; --ink2:#5d635f; --bg:#ecebe6; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif; }
  .bar { position: sticky; top: 0; z-index: 10; background: rgba(236,235,230,.86); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); border-bottom: 1px solid rgba(0,0,0,.06); }
  .bar-in { max-width: 1240px; margin: 0 auto; padding: 12px 32px; display: flex; align-items: center; gap: 14px; }
  .bar h1 { font-size: 17px; margin: 0; letter-spacing: -0.01em; }
  .bar .sp { flex: 1; }
  .link { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; user-select: none; font-size: 14px; }
  .link input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .link .tg { width: 38px; height: 22px; border-radius: 99px; background: #c9c7c0; position: relative; transition: background .2s; }
  .link .tg::after { content: ""; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.2); transition: transform .25s cubic-bezier(.3,1.3,.5,1); }
  .link input:checked + .tg { background: #3d5b43; }
  .link input:checked + .tg::after { transform: translateX(16px); }
  .link input:focus-visible + .tg, .btn:focus-visible, .pop:focus-visible { outline: 2px solid #3d5b43; outline-offset: 2px; }
  .btn, .pop { border: 1px solid rgba(0,0,0,.14); background: #fff; border-radius: 999px; padding: 5px 13px; font: inherit; font-size: 13px; cursor: pointer; color: var(--ink); }
  .pop { padding: 4px 12px; }
  .btn:hover, .pop:hover { background: var(--ink); color: #fff; }
  .intro { max-width: 1240px; margin: 0 auto; padding: 26px 32px 0; color: var(--ink2); }
  .intro p { margin: 0; }
  .row { max-width: 1240px; margin: 0 auto; padding: 34px 32px 44px; border-bottom: 1px solid rgba(0,0,0,.07); }
  .row header { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap; margin-bottom: 20px; }
  .row h2 { font-size: 21px; margin: 0; letter-spacing: -0.01em; }
  .row header p { margin: 0; color: var(--ink2); }
  .acts { margin-left: auto; display: flex; gap: 8px; }
  .devices { display: flex; align-items: flex-end; gap: 36px; flex-wrap: wrap; }
  figure { margin: 0; position: relative; }
  figcaption { position: absolute; left: 0; right: 0; bottom: -26px; text-align: center; font-size: 12px; color: var(--ink2); }
  .ipad { --w: ${tablet.w}px; --h: ${tablet.h}px; padding: 9px; border-radius: 30px; background: #232426; box-shadow: 0 0 0 1px #3c3d40 inset, 0 26px 50px -22px rgba(0,0,0,.35); }
  .iphone { --w: ${phone.w}px; --h: ${phone.h}px; --s2: calc(var(--s) * 1.18); padding: 6px; border-radius: 46px; background: #232426; box-shadow: 0 0 0 1px #3c3d40 inset, 0 26px 50px -22px rgba(0,0,0,.35); }
  .screen { position: relative; overflow: hidden; background: #f4f4f1; width: calc(var(--w) * var(--s)); height: calc(var(--h) * var(--s)); border-radius: 22px; }
  .iphone .screen { width: calc(var(--w) * var(--s2)); height: calc(var(--h) * var(--s2)); border-radius: 40px; }
  .screen iframe { position: absolute; top: 0; left: 0; border: 0; width: var(--w); height: var(--h); transform: scale(var(--s)); transform-origin: 0 0; background: #f4f4f1; }
  .iphone .screen iframe { transform: scale(var(--s2)); top: calc(${phone.statusBar}px * var(--s2)); height: ${phone.h - phone.statusBar}px; }
  /* A browser gives the app no status bar or safe area: draw one, the app starts below it. */
  .iphone .screen::before { content: "9:41"; position: absolute; top: 0; left: 0; right: 0; height: calc(${phone.statusBar}px * var(--s2)); padding-left: calc(34px * var(--s2));
    display: flex; align-items: center; font: 600 calc(16px * var(--s2)) -apple-system, system-ui, sans-serif; color: #1d211e; background: #f7f6f2; }
  .iphone .screen::after { content: ""; position: absolute; top: calc(19px * var(--s2)); right: calc(30px * var(--s2)); width: calc(24px * var(--s2)); height: calc(12px * var(--s2));
    border: 1.5px solid #1d211e; border-radius: 4px; box-shadow: inset 0 0 0 1.5px #f7f6f2, inset 0 0 0 20px #1d211e; }
  .island { position: absolute; top: 14px; left: 50%; width: 84px; height: 24px; margin-left: -42px; border-radius: 20px; background: #000; pointer-events: none; }
  .loading { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; color: var(--ink2); font-size: 13px; background: #f4f4f1; transition: opacity .4s; pointer-events: none; }
  .loaded .loading { opacity: 0; }
  .flash { animation: flash .6s ease; }
  @keyframes flash { 0% { box-shadow: 0 0 0 3px rgba(61,91,67,.55), 0 26px 50px -22px rgba(0,0,0,.35); } 100% { box-shadow: 0 0 0 1px #3c3d40 inset, 0 26px 50px -22px rgba(0,0,0,.35); } }
  @media (prefers-reduced-motion: reduce) { .flash { animation: none; } .loading, .link .tg, .link .tg::after { transition: none; } }
  .foot { max-width: 1240px; margin: 0 auto; padding: 24px 32px 60px; color: var(--ink2); font-size: 13px; }
`;

function row(side: { label: string; note: string }, i: number): string {
  const label = escapeHtml(side.label);
  const device = (key: "tablet" | "phone", cls: string) => {
    const name = DEVICES[key].name;
    const island = key === "phone" ? `<i class="island"></i>` : "";
    return `<figure class="${cls}"><div class="screen"><iframe data-side="${i}" data-device="${key}" title="${label} · ${name}"></iframe><div class="loading">载入中…</div></div>${island}<figcaption>${name}</figcaption></figure>`;
  };
  return `<section class="row">
  <header><h2>${label}</h2>${side.note ? `<p>${escapeHtml(side.note)}</p>` : ""}<div class="acts">
    <button class="pop" data-side="${i}" data-device="tablet">iPad 全屏</button><button class="pop" data-side="${i}" data-device="phone">iPhone 全屏</button></div></header>
  <div class="devices">
    ${device("tablet", "ipad")}
    ${device("phone", "iphone")}
  </div>
</section>`;
}

export function renderPage(input: PageInput): string {
  const { config } = input;
  const title = escapeHtml(config.title);
  const compare = `<template id="pack-compare"><style>${STYLE}</style>
<div class="bar"><div class="bar-in">
  <h1>${title}</h1><span class="sp"></span>
  <label class="link" title="打开时按 iPad 和 iPhone 的手指触摸运行（没有悬浮效果）；关闭时可以用鼠标悬浮"><input type="checkbox" id="finger"><span class="tg"></span>手指触摸</label>
  <label class="link" title="在任意一台设备上的点按和滚动会同步到其他设备"><input type="checkbox" id="link" checked><span class="tg"></span>联动操作</label>
  <button class="btn" id="reset">全部回到首页</button>
</div></div>
<div class="intro"><p>${escapeHtml(input.intro)}</p></div>
${config.sides.map(row).join("\n")}
<div class="foot">${escapeHtml(input.foot)}</div>
</template>`;
  const sides = input.sides.map((b64, i) => `<script id="pack-side-${i}" type="text/plain">${b64}</script>`).join("\n");
  const runtime = input.runtime.replace(/<\/script/gi, "<\\/script");
  return `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title></head><body>
${compare}
<script id="pack-config" type="application/json">${scriptJson(config)}</script>
<script id="pack-files" type="text/plain">${input.files}</script>
${sides}
<script>${runtime}</script>
</body></html>
`;
}
