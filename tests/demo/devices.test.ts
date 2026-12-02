// The device preview page's arithmetic (docs/platform/726, "设备预览"): what
// each frame loads and how the frames are packed into the window.
import { describe, expect, test } from "bun:test";
import { DEVICES, fitOne, frameSrc, outerSize, packRows, readLayout, targetBase } from "../../src/demo/devices";

const ORIGIN = "http://127.0.0.1:5190";
const byId = (id: string) => DEVICES.find((d) => d.id === id)!;

describe("frameSrc", () => {
  test("each form gets the shell and touch parameters it needs", () => {
    expect(frameSrc(byId("phone-portrait"), "", ORIGIN)).toBe(`${ORIGIN}/?shell=phone&touch=1`);
    expect(frameSrc(byId("ipad-landscape"), "", ORIGIN)).toBe(`${ORIGIN}/?shell=desktop&touch=1`);
    expect(frameSrc(byId("desktop"), "", ORIGIN)).toBe(`${ORIGIN}/`);
  });

  test("passes the page's own parameters through, minus layout and target", () => {
    const src = new URL(frameSrc(byId("ipad-portrait"), "?scenario=lumen-voice&layout=desktop&target=x", ORIGIN));
    expect(Object.fromEntries(src.searchParams)).toEqual({ scenario: "lumen-voice", shell: "desktop", touch: "1" });
  });

  test("the device's parameters win over the page's", () => {
    const src = new URL(frameSrc(byId("desktop"), "?shell=phone", ORIGIN));
    expect(src.searchParams.get("shell")).toBe("phone");
    const phone = new URL(frameSrc(byId("phone-portrait"), "?shell=desktop&touch=0", ORIGIN));
    expect(phone.searchParams.get("shell")).toBe("phone");
    expect(phone.searchParams.get("touch")).toBe("1");
  });

  test("?target= points the frames at another demo server", () => {
    expect(frameSrc(byId("desktop"), "?target=http://127.0.0.1:5193&scenario=a", ORIGIN)).toBe(
      "http://127.0.0.1:5193/?scenario=a",
    );
  });
});

test("targetBase keeps only http(s) origins", () => {
  expect(targetBase("?target=http://127.0.0.1:5193/some/path", ORIGIN)).toBe("http://127.0.0.1:5193/");
  expect(targetBase("?target=javascript:alert(1)", ORIGIN)).toBe(`${ORIGIN}/`);
  expect(targetBase("?target=not a url", ORIGIN)).toBe(`${ORIGIN}/`);
  expect(targetBase("", ORIGIN)).toBe(`${ORIGIN}/`);
});

test("readLayout falls back to all for an unknown device", () => {
  expect(readLayout("?layout=ipad-portrait")).toBe("ipad-portrait");
  expect(readLayout("?layout=fridge")).toBe("all");
  expect(readLayout("")).toBe("all");
});

describe("packRows", () => {
  const sizes = DEVICES.map(outerSize);

  test("every frame is placed once, in order", () => {
    const { rows } = packRows(sizes, { w: 1880, h: 990 }, 28, 26);
    expect(rows.flat()).toEqual(sizes.map((_, i) => i));
  });

  test("the packing fits the space it was given", () => {
    for (const avail of [{ w: 1880, h: 990 }, { w: 1240, h: 700 }, { w: 3800, h: 1000 }]) {
      const { rows, scale } = packRows(sizes, avail, 28, 26);
      expect(scale).toBeGreaterThan(0);
      for (const row of rows) {
        const w = row.reduce((s, i) => s + sizes[i].w * scale, 0) + 28 * (row.length - 1);
        expect(w).toBeLessThanOrEqual(avail.w + 1e-6);
      }
      const h = rows.reduce((s, row) => s + 26 + Math.max(...row.map((i) => sizes[i].h)) * scale, 0) + 28 * (rows.length - 1);
      expect(h).toBeLessThanOrEqual(avail.h + 1e-6);
    }
  });

  test("a very wide window takes one row", () => {
    expect(packRows(sizes, { w: 20000, h: 1000 }, 28, 26).rows).toHaveLength(1);
  });
});

test("fitOne never enlarges", () => {
  expect(fitOne({ w: 400, h: 800 }, { w: 1880, h: 990 }, 26)).toBe(1);
  expect(fitOne({ w: 868, h: 1228 }, { w: 1880, h: 990 }, 26)).toBeCloseTo(964 / 1228);
});
