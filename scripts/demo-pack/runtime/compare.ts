// The page opened plainly (double-click): the comparison view. Every device is
// an iframe of this same file with ?pack-frame=1, so each app has a real URL to
// read its parameters from and resolve its absolute paths against.

import type { PackConfig } from "./config";
import { DEVICES, frameUrl, type Device } from "./urls";

function fit() {
  // The iPad and the (1.18x larger) iPhone side by side within the content width.
  const avail = Math.min(1240, innerWidth) - 64 - 36 - 18 - 12;
  const s = Math.max(0.26, Math.min(0.64, avail / (DEVICES.tablet.w + DEVICES.phone.w * 1.18)));
  document.documentElement.style.setProperty("--s", s.toFixed(3));
}

export function bootCompare(config: PackConfig): void {
  const tpl = document.getElementById("pack-compare") as HTMLTemplateElement | null;
  if (!tpl) return;
  document.body.prepend(tpl.content.cloneNode(true));
  tpl.remove();
  fit();
  addEventListener("resize", fit);

  const frames = Array.from(document.querySelectorAll<HTMLIFrameElement>("iframe[data-side]"));
  // 手指 answers every pointer query as an iPad without a trackpad does, so
  // nothing hovers; 鼠标 lets a mouse on this page hover the apps as a pointer would.
  const finger = document.getElementById("finger") as HTMLInputElement;
  const urlOf = (side: number, device: Device) => frameUrl(location.href, side, device, config.scenario, finger.checked);
  const load = (f: HTMLIFrameElement) => {
    f.closest(".screen")?.classList.remove("loaded");
    f.src = urlOf(Number(f.dataset.side), f.dataset.device as Device);
  };
  frames.forEach(load);

  const link = document.getElementById("link") as HTMLInputElement;
  addEventListener("message", (e) => {
    const m = e.data as { type?: string } | null;
    if (!m || typeof m !== "object") return;
    const from = frames.find((f) => f.contentWindow === e.source);
    if (!from) return;
    if (m.type === "pack:ready") {
      from.closest(".screen")?.classList.add("loaded");
      return;
    }
    if (m.type === "pack:error") {
      const note = from.closest(".screen")?.querySelector(".loading");
      if (note) note.textContent = "这台设备没能启动";
      return;
    }
    if (!link.checked || (m.type !== "pack:click" && m.type !== "pack:scroll")) return;
    for (const f of frames) {
      if (f === from || !f.contentWindow) continue;
      const apply = m.type === "pack:click" ? "pack:apply-click" : "pack:apply-scroll";
      f.contentWindow.postMessage({ ...m, type: apply }, "*");
      if (m.type === "pack:click") {
        const fig = f.closest("figure");
        if (fig) {
          fig.classList.remove("flash");
          void (fig as HTMLElement).offsetWidth;
          fig.classList.add("flash");
        }
      }
    }
  });

  document.getElementById("reset")?.addEventListener("click", () => frames.forEach(load));
  finger.addEventListener("change", () => frames.forEach(load));

  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>("button.pop"))) {
    b.addEventListener("click", () => {
      const w = window.open(urlOf(Number(b.dataset.side), b.dataset.device as Device), "_blank");
      if (!w) alert("浏览器拦截了新窗口，请允许本页打开弹出窗口。");
    });
  }
}
