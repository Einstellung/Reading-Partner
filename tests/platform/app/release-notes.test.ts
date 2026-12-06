import { describe, expect, test } from "bun:test";
import {
  compareVersions,
  fetchReleaseNotes,
  parseReleaseBody,
  parseVersion,
  RELEASES_API,
  releasesBetween,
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
  test("asks the releases API and cuts the answer to the range", async () => {
    let asked = "";
    const r = await fetchReleaseNotes("0.30.2", "0.30.3", async (url) => {
      asked = url;
      return new Response(JSON.stringify([release("v0.30.3"), release("v0.30.2")]));
    });
    expect(asked).toBe(RELEASES_API);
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

  test("throws on an HTTP failure", async () => {
    await expect(
      fetchReleaseNotes("0.30.2", "0.30.3", async () => new Response("rate limited", { status: 403 })),
    ).rejects.toThrow("HTTP 403");
  });
});
