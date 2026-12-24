import { describe, expect, test } from "bun:test";
import {
  compareVersions,
  fetchReleaseNotes,
  parseReleaseBody,
  parseVersion,
  R2_RELEASES_API,
  RELEASES_API,
  releasesBetween,
  splitReleaseItem,
  type GitHubRelease,
} from "../../../src/platform/app/release-notes";

const BODY = [
  "Voice input comes first on iPhone and iPad, and voice calls work again.",
  "",
  "- Voice-first input: every chat input now opens as a Hold to Talk bar.",
  "- Voice calls: a call that failed to start",
  "  left the call key dead.",
  "- The box: cards left by `Intel` are **removed**.",
  "",
  "Stored data: Intel's items in box/ are deleted.",
  "",
  "Known limitations: not yet checked on a real iPhone.",
].join("\n");

function release(tag: string, extra: Partial<GitHubRelease> = {}): GitHubRelease {
  return { tag_name: tag, body: `Release ${tag}.\n\n- One change.`, draft: false, prerelease: false, ...extra };
}

describe("parseVersion / compareVersions", () => {
  test("reads tags with or without the v", () => {
    expect(parseVersion("v0.30.3")).toEqual([0, 30, 3]);
    expect(parseVersion("1.2.10")).toEqual([1, 2, 10]);
    expect(parseVersion("dev")).toBeNull();
    expect(parseVersion("0.0.0-demo")).toBeNull();
  });

  test("compares numerically, not as strings", () => {
    expect(compareVersions([0, 27, 10], [0, 27, 9])).toBeGreaterThan(0);
    expect(compareVersions([0, 9, 0], [0, 10, 0])).toBeLessThan(0);
    expect(compareVersions([1, 0, 0], [1, 0, 0])).toBe(0);
  });
});

describe("parseReleaseBody", () => {
  test("keeps the lead and the bullets, drops Stored data and Known limitations", () => {
    expect(parseReleaseBody(BODY)).toEqual([
      { kind: "paragraph", text: "Voice input comes first on iPhone and iPad, and voice calls work again." },
      {
        kind: "list",
        items: [
          "Voice-first input: every chat input now opens as a Hold to Talk bar.",
          "Voice calls: a call that failed to start left the call key dead.",
          "The box: cards left by Intel are removed.",
        ],
      },
    ]);
  });

  test("stops at the older heading form of the tail", () => {
    const body = "Lead.\n\nSecond paragraph.\r\n\r\n### Stored data\n- Nothing new.\n\n### Known limitations\n- Some.";
    expect(parseReleaseBody(body)).toEqual([
      { kind: "paragraph", text: "Lead." },
      { kind: "paragraph", text: "Second paragraph." },
    ]);
  });

  test("a heading that is not the tail is kept", () => {
    expect(parseReleaseBody("Lead.\n\n## Reader\n- Faster.")).toEqual([
      { kind: "paragraph", text: "Lead." },
      { kind: "heading", text: "Reader" },
      { kind: "list", items: ["Faster."] },
    ]);
  });

  test("an empty body has no blocks", () => {
    expect(parseReleaseBody("")).toEqual([]);
  });
});

describe("splitReleaseItem", () => {
  test("splits a short lead term off the bullet", () => {
    expect(splitReleaseItem("Voice-first input: every chat input now opens as a Hold to Talk bar.")).toEqual({
      term: "Voice-first input",
      text: "every chat input now opens as a Hold to Talk bar.",
    });
    expect(splitReleaseItem("Fixed: a door chat reply could be missing.")).toEqual({
      term: "Fixed",
      text: "a door chat reply could be missing.",
    });
  });

  test("keeps a sentence whose colon comes late", () => {
    const item = "Desktop voice input is back on macOS and Windows: the microphone records.";
    expect(splitReleaseItem(item)).toEqual({ term: null, text: item });
    const clause = "Books without a cover image, including every PDF, get a typeset cover: a soft tint.";
    expect(splitReleaseItem(clause)).toEqual({ term: null, text: clause });
  });

  test("keeps a bullet with no colon, or a colon inside the text", () => {
    expect(splitReleaseItem("Scrollbars are hidden everywhere.")).toEqual({
      term: null,
      text: "Scrollbars are hidden everywhere.",
    });
    const inner = "Pictures use your provider (ChatGPT sign-in: gpt-image-2).";
    expect(splitReleaseItem(inner)).toEqual({ term: null, text: inner });
  });

  test("needs text after the colon", () => {
    expect(splitReleaseItem("Voice calls:")).toEqual({ term: null, text: "Voice calls:" });
    expect(splitReleaseItem("Time: 10:30 is the slot")).toEqual({ term: "Time", text: "10:30 is the slot" });
  });
});

describe("releasesBetween", () => {
  const all = [
    release("v0.31.0"),
    release("v0.30.10"),
    release("v0.30.9"),
    release("v0.30.4", { draft: true }),
    release("v0.30.5-beta", { prerelease: true }),
    release("v0.30.3"),
    release("v0.30.2"),
    release("nightly"),
  ];

  test("after the current version up to the new one, newest first", () => {
    const r = releasesBetween([...all].reverse(), "0.30.2", "0.30.10");
    expect(r.notes.map((n) => n.version)).toEqual(["0.30.10", "0.30.9", "0.30.3"]);
    expect(r.total).toBe(3);
  });

  test("caps the list and keeps the full count", () => {
    const r = releasesBetween(all, "0.30.2", "0.31.0", 2);
    expect(r.notes.map((n) => n.version)).toEqual(["0.31.0", "0.30.10"]);
    expect(r.total).toBe(4);
  });

  test("a dev build has no lower bound", () => {
    expect(releasesBetween(all, "dev", "0.30.3").notes.map((n) => n.version)).toEqual(["0.30.3", "0.30.2"]);
  });
});

describe("fetchReleaseNotes", () => {
  test("asks R2 first and skips GitHub API when R2 succeeds", async () => {
    const asked: string[] = [];
    const r = await fetchReleaseNotes("0.30.2", "0.30.3", async (url) => {
      asked.push(url);
      return new Response(JSON.stringify([release("v0.30.3"), release("v0.30.2")]));
    });
    expect(asked).toEqual([R2_RELEASES_API]);
    expect(r.notes).toEqual([
      {
        version: "0.30.3",
        publishedAt: null,
        blocks: [
          { kind: "paragraph", text: "Release v0.30.3." },
          { kind: "list", items: ["One change."] },
        ],
      },
    ]);
  });

  test("falls back to GitHub API when R2 returns non-OK or throws", async () => {
    const asked1: string[] = [];
    const r1 = await fetchReleaseNotes("0.30.2", "0.30.3", async (url) => {
      asked1.push(url);
      if (url === R2_RELEASES_API) return new Response("not found", { status: 404 });
      return new Response(JSON.stringify([release("v0.30.3")]));
    });
    expect(asked1).toEqual([R2_RELEASES_API, RELEASES_API]);
    expect(r1.notes.map((n) => n.version)).toEqual(["0.30.3"]);

    const asked2: string[] = [];
    const r2 = await fetchReleaseNotes("0.30.2", "0.30.3", async (url) => {
      asked2.push(url);
      if (url === R2_RELEASES_API) throw new TypeError("network down");
      return new Response(JSON.stringify([release("v0.30.3")]));
    });
    expect(asked2).toEqual([R2_RELEASES_API, RELEASES_API]);
    expect(r2.notes.map((n) => n.version)).toEqual(["0.30.3"]);
  });

  test("throws when all endpoints fail", async () => {
    await expect(
      fetchReleaseNotes("0.30.2", "0.30.3", async () => new Response("rate limited", { status: 403 })),
    ).rejects.toThrow("HTTP 403");
  });
});
