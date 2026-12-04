import { describe, expect, test } from "bun:test";
import { parseArgs } from "../../scripts/demo-pack/args";
import { mimeOf, packContainer, unpackContainer, unusedFontFallbacks } from "../../scripts/demo-pack/container";
import { escapeHtml, renderPage } from "../../scripts/demo-pack/page";
import { labelOf, pickCandidate, scrollRatio } from "../../scripts/demo-pack/runtime/mirror";
import { frameUrl, packedPath, rewriteCssUrls } from "../../scripts/demo-pack/runtime/urls";
import { toClassic } from "../../scripts/demo-pack/runtime/worker-source";

describe("container", () => {
  test("round-trips entries, empty ones included", () => {
    const enc = new TextEncoder();
    const packed = packContainer([
      { name: "js", bytes: enc.encode("console.log(1)") },
      { name: "empty", bytes: new Uint8Array() },
      { name: "bin", bytes: new Uint8Array([0, 255, 7]) },
    ]);
    const out = unpackContainer(packed);
    expect(new TextDecoder().decode(out.get("js"))).toBe("console.log(1)");
    expect(out.get("empty")?.length).toBe(0);
    expect([...out.get("bin")!]).toEqual([0, 255, 7]);
  });

  test("unpacks from a view that does not start at the buffer's origin", () => {
    const packed = packContainer([{ name: "a", bytes: new Uint8Array([1, 2]) }]);
    const shifted = new Uint8Array(packed.length + 3);
    shifted.set(packed, 3);
    expect([...unpackContainer(shifted.subarray(3)).get("a")!]).toEqual([1, 2]);
  });

  test("types files by extension", () => {
    expect(mimeOf("/pdfium/pdfium.wasm")).toBe("application/wasm");
    expect(mimeOf("/assets/pdf.worker.min-x.mjs")).toBe("text/javascript");
    expect(mimeOf("/assets/frankenstein-x.epub")).toBe("application/epub+zip");
    expect(mimeOf("/assets/unknown.bin")).toBe("application/octet-stream");
  });

  test("drops only font fallbacks whose family ships a woff2", () => {
    const drop = unusedFontFallbacks([
      "/assets/KaTeX_Main-Bold-waoOVXN0.ttf",
      "/assets/KaTeX_Main-Bold-Jm3AIy58.woff",
      "/assets/KaTeX_Main-Bold-Cx986IdX.woff2",
      "/assets/Other-Regular-abcdefgh.ttf",
      "/fonts/NotoSerif-Regular.woff2",
    ]);
    expect([...drop].sort()).toEqual(["/assets/KaTeX_Main-Bold-Jm3AIy58.woff", "/assets/KaTeX_Main-Bold-waoOVXN0.ttf"]);
  });
});

describe("urls", () => {
  test("a frame is the page itself with the app's query parameters", () => {
    const url = new URL(frameUrl("file:///home/u/pack.html?pack-frame=1#x", 1, "phone", "lumen-voice"));
    expect(url.pathname).toBe("/home/u/pack.html");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      "pack-frame": "1",
      "pack-side": "1",
      "pack-device": "phone",
      scenario: "lumen-voice",
      shell: "phone",
      touch: "1",
      os: "ios",
    });
    expect(new URL(frameUrl("file:///p.html", 0, "tablet", "s")).searchParams.get("shell")).toBe("desktop");
    expect(new URL(frameUrl("file:///p.html", 0, "tablet", "s", false)).searchParams.get("touch")).toBe("0");
    expect(new URL(frameUrl("file:///p.html", 0, "tablet", "s", false)).searchParams.get("os")).toBe("ios");
  });

  const has = (p: string) => p === "/pdfium/pdfium.wasm" || p === "/fonts/Noto Serif.woff2";
  test("maps the app's absolute paths on a file:// page, Windows drives included", () => {
    expect(packedPath("/pdfium/pdfium.wasm", "file:///home/u/pack.html?x=1", has)).toBe("/pdfium/pdfium.wasm");
    expect(packedPath(new URL("/pdfium/pdfium.wasm", "file:///C:/Users/u/pack.html").href, "file:///C:/Users/u/pack.html", has)).toBe(
      "/pdfium/pdfium.wasm",
    );
    expect(packedPath("/fonts/Noto%20Serif.woff2", "http://127.0.0.1:5219/", has)).toBe("/fonts/Noto Serif.woff2");
  });

  test("leaves other hosts, blobs and unknown paths alone", () => {
    expect(packedPath("https://example.com/pdfium/pdfium.wasm", "file:///p.html", has)).toBeNull();
    expect(packedPath("blob:null/1234", "file:///p.html", has)).toBeNull();
    expect(packedPath("/nope.wasm", "file:///p.html", has)).toBeNull();
  });

  test("rewrites root-relative url() in CSS, quoted or not", () => {
    const css = `a{src:url(/fonts/a.woff2) format("woff2"),url('/assets/b.woff')}b{background:url("/x.png")}c{background:url(data:image/png;base64,AA)}`;
    const map = (p: string) => (p === "/x.png" ? null : `blob:null/${p.split("/").pop()}`);
    expect(rewriteCssUrls(css, map)).toBe(
      `a{src:url(blob:null/a.woff2) format("woff2"),url('blob:null/b.woff')}b{background:url("/x.png")}c{background:url(data:image/png;base64,AA)}`,
    );
  });
});

describe("worker sources", () => {
  test("a bundle with a trailing export list runs classic without it", () => {
    expect(toClassic(`var a=1;self.onmessage=()=>{};export{a as A};\n//# sourceMappingURL=x.map\n`)).toBe(`var a=1;self.onmessage=()=>{};\n`);
  });

  test("import.meta.url becomes the worker's own URL", () => {
    expect(toClassic("var s = import.meta.url; f(s);")).toBe("var s = self.location.href; f(s);");
  });

  test("real module syntax keeps the worker a module", () => {
    expect(toClassic(`import{x}from"./x.js";x()`)).toBeNull();
    expect(toClassic(`var a;\nexport default a`)).toBeNull();
    expect(toClassic(`if(import.meta.env)f()`)).toBeNull();
  });

  test("the words import and export inside code are not statements", () => {
    const src = `const importScripts2=1;obj.export=2;f("import x");`;
    expect(toClassic(src)).toBe(src);
  });
});

describe("mirror", () => {
  test("a control is named by aria-label, then title, then text", () => {
    expect(labelOf({ aria: " 设置 ", title: "x", text: "y" })).toBe("设置");
    expect(labelOf({ aria: "", title: "全屏", text: "y" })).toBe("全屏");
    expect(labelOf({ text: "  继续\n  阅读 " })).toBe("继续 阅读");
    expect(labelOf({})).toBe("");
  });

  test("replays on the same-named control at the same index, or the last one", () => {
    const list = [
      { tag: "button", label: "打开" },
      { tag: "a", label: "打开" },
      { tag: "button", label: "打开" },
      { tag: "button", label: "设置" },
    ];
    expect(pickCandidate({ tag: "button", label: "打开", index: 1 }, list)).toBe(2);
    expect(pickCandidate({ tag: "button", label: "打开", index: 5 }, list)).toBe(2);
    expect(pickCandidate({ tag: "button", label: "关闭", index: 0 }, list)).toBe(-1);
  });

  test("scroll ratio is clamped and 0 when nothing scrolls", () => {
    expect(scrollRatio(50, 300, 200)).toBe(0.5);
    expect(scrollRatio(500, 300, 200)).toBe(1);
    expect(scrollRatio(10, 200, 200)).toBe(0);
  });
});

describe("args", () => {
  test("sides in order, notes by label, defaults", () => {
    const a = parseArgs(["--side", "Before=/w/a", "--side", "After=main~1", "--note", "After=新的顶栏", "--out", "x.html"]);
    expect(a.sides).toEqual([
      { label: "Before", source: "/w/a", note: "" },
      { label: "After", source: "main~1", note: "新的顶栏" },
    ]);
    expect(a.scenario).toBe("lumen-voice");
    expect(a.out).toBe("x.html");
  });

  test("refuses what it cannot run", () => {
    expect(() => parseArgs(["--side", "A=/a", "--out", "x.html"])).toThrow(/two --side/);
    expect(() => parseArgs(["--side", "A=/a", "--side", "A=/b", "--out", "x.html"])).toThrow(/differ/);
    expect(() => parseArgs(["--side", "A=/a", "--side", "B=/b"])).toThrow(/--out/);
    expect(() => parseArgs(["--side", "A=/a", "--side", "B=/b", "--out", "x", "--note", "C=x"])).toThrow(/unknown side/);
    expect(() => parseArgs(["--side", "nolabel"])).toThrow(/Label=value/);
  });
});

describe("page", () => {
  const page = renderPage({
    config: { title: "A <b> & c", scenario: "lumen-voice", sides: [{ label: "Before", note: "x</p>" }, { label: "After", note: "" }] },
    intro: "intro",
    foot: "foot",
    files: "AAAA",
    sides: ["BBBB", "CCCC"],
    runtime: `console.log("</script>")`,
  });

  test("one row per side, an iPad and an iPhone in each, labels escaped", () => {
    expect(page.match(/<section class="row">/g)?.length).toBe(2);
    expect(page.match(/<iframe data-side="1"/g)?.length).toBe(2);
    expect(page).toContain("A &lt;b&gt; &amp; c");
    expect(page).toContain("<p>x&lt;/p&gt;</p>");
    expect(escapeHtml(`"<&>`)).toBe("&quot;&lt;&amp;&gt;");
  });

  test("payloads and runtime cannot end their script early", () => {
    expect(page).toContain(`<script id="pack-side-1" type="text/plain">CCCC</script>`);
    expect(page).toContain(`console.log("<\\/script>")`);
    const config = page.match(/<script id="pack-config" type="application\/json">(.*?)<\/script>/)?.[1] ?? "";
    expect(JSON.parse(config).title).toBe("A <b> & c");
    expect(config).not.toContain("<");
  });
});
