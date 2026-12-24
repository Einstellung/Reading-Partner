// What changed between the running desktop version and the one waiting for a
// restart (docs/76): the GitHub Releases of the public repo, cut to the range
// and to the part of each body written for the reader.
//
// The webview's CSP blocks api.github.com, so in Tauri the request goes through
// the http plugin (tauri-fetch.ts). The parsing below is pure.

import { isTauri, type FetchFn } from "./host";
import { cleanTauriFetch } from "./tauri-fetch";

export const RELEASES_PAGE = "https://readwithlumen.com/#download";
export const R2_RELEASES_API = "https://downloads.readwithlumen.com/releases.json";
export const RELEASES_API = "https://api.github.com/repos/Einstellung/Reading-Partner/releases?per_page=100";
export const RELEASE_NOTES_ENDPOINTS = [R2_RELEASES_API, RELEASES_API] as const;

// The most releases the dialog lists. Someone this far behind reads the
// newest ones; the rest are a link away.
export const RELEASE_NOTES_CAP = 20;

/** The fields of a GitHub release this module reads. */
export interface GitHubRelease {
  tag_name: string;
  body?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string | null;
}

export type ReleaseBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] };

export interface ReleaseNote {
  version: string;
  publishedAt: string | null;
  blocks: ReleaseBlock[];
}

export interface ReleaseNotes {
  /** Newest first, at most the cap. */
  notes: ReleaseNote[];
  /** Every release in the range, before the cap. */
  total: number;
}

type Version = [number, number, number];

/** "v0.30.3" or "0.30.3" as numbers; null for anything else ("dev"). */
export function parseVersion(s: string): Version | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(s.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

// Where the part of a body meant for the reader ends. Recent bodies open these
// as paragraphs ("Stored data: …"), older ones as headings ("### Stored data").
const TAIL = /^(?:#{1,6}\s*)?(?:\*\*)?(?:stored data|known limitations)\b/i;
const ITEM = /^[-*]\s+/;
const HEADING = /^#{1,6}\s+/;

// Inline markdown read as plain text: the notes are short sentences, and a
// backtick or two asterisks left in place reads worse than none.
function plain(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** A release body as paragraphs and lists, up to its Stored data / Known limitations tail. */
export function parseReleaseBody(body: string): ReleaseBlock[] {
  const blocks: ReleaseBlock[] = [];
  const paragraphs = body.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/);
  for (const paragraph of paragraphs) {
    const lines = paragraph.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    if (TAIL.test(lines[0])) break;
    let text: string[] = [];
    let items: string[] | null = null;
    const flushText = () => {
      if (text.length) blocks.push({ kind: "paragraph", text: plain(text.join(" ")) });
      text = [];
    };
    const flushItems = () => {
      if (items?.length) blocks.push({ kind: "list", items: items.map(plain) });
      items = null;
    };
    for (const line of lines) {
      if (ITEM.test(line)) {
        flushText();
        items ??= [];
        items.push(line.replace(ITEM, ""));
      } else if (HEADING.test(line)) {
        flushItems();
        flushText();
        blocks.push({ kind: "heading", text: plain(line.replace(HEADING, "")) });
      } else if (items) {
        // A wrapped item.
        items[items.length - 1] += ` ${line}`;
      } else {
        text.push(line);
      }
    }
    flushItems();
    flushText();
  }
  return blocks.filter((b) => (b.kind === "list" ? b.items.length > 0 : b.text !== ""));
}

/** A bullet split into its lead term and the rest ("Voice calls: a call that…"). */
export interface ReleaseItem {
  /** The short label before the colon, or null when the bullet has none. */
  term: string | null;
  text: string;
}

// A term is a label, not a clause: a few words with no sentence punctuation
// before the first colon. "Desktop voice input is back on macOS and Windows:"
// is a sentence that happens to have a colon in it, and stays whole.
const TERM_MAX_WORDS = 4;
const TERM_MAX_CHARS = 32;
const TERM = /^([^:.,;!?()]+):\s+(\S.*)$/s;

/** Split a bullet's leading "Term: " off its text, when it opens with one. */
export function splitReleaseItem(item: string): ReleaseItem {
  const m = TERM.exec(item);
  if (m) {
    const term = m[1].trim();
    if (term.length <= TERM_MAX_CHARS && term.split(/\s+/).length <= TERM_MAX_WORDS) {
      return { term, text: m[2] };
    }
  }
  return { term: null, text: item };
}

/**
 * The published releases after `current` up to and including `next`, newest
 * first and capped. A `current` that is not a version (a dev build) bounds
 * nothing below.
 */
export function releasesBetween(
  releases: readonly GitHubRelease[],
  current: string,
  next: string,
  cap = RELEASE_NOTES_CAP,
): ReleaseNotes {
  const from = parseVersion(current);
  const to = parseVersion(next);
  const inRange = releases
    .filter((r) => !r.draft && !r.prerelease)
    .map((r) => ({ r, v: parseVersion(r.tag_name) }))
    .filter((x): x is { r: GitHubRelease; v: Version } => x.v !== null)
    .filter(({ v }) => (!from || compareVersions(v, from) > 0) && (!to || compareVersions(v, to) <= 0))
    .sort((a, b) => compareVersions(b.v, a.v));
  return {
    total: inRange.length,
    notes: inRange.slice(0, cap).map(({ r, v }) => ({
      version: v.join("."),
      publishedAt: r.published_at ?? null,
      blocks: parseReleaseBody(r.body ?? ""),
    })),
  };
}

const fetchOutside: FetchFn = (url, init) => fetch(url, init);

/** Fetch the releases (R2 first, GitHub API fallback) and cut them to the range. Throws if all endpoints fail. */
export async function fetchReleaseNotes(
  current: string,
  next: string,
  fetchImpl: FetchFn = isTauri() ? cleanTauriFetch : fetchOutside,
): Promise<ReleaseNotes> {
  let lastError: unknown;
  for (const endpoint of RELEASE_NOTES_ENDPOINTS) {
    try {
      const accept = endpoint === R2_RELEASES_API ? "application/json" : "application/vnd.github+json";
      const res = await fetchImpl(endpoint, {
        headers: { Accept: accept, "User-Agent": "Lumen" },
      });
      if (!res.ok) throw new Error(`Releases (${endpoint}): HTTP ${res.status}`);
      const data: unknown = await res.json();
      if (!Array.isArray(data)) throw new Error(`Releases (${endpoint}): not a list`);
      return releasesBetween(data as GitHubRelease[], current, next);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
