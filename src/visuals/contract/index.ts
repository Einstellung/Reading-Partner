// The shared contract of the explanatory visuals (docs/reading/1007): the
// shapes the tool, the frame, the precheck and the writing guide agree on.
// Types and constants only; each part lives in its own module beside this one.

/** Bumped when the mount protocol or the frame document changes shape. */
export const VISUAL_RUNTIME_VERSION = 1;

/** The libraries bundled with the app that a visual may ask for. */
export const VISUAL_LIBRARIES = ["d3", "three", "katex"] as const;
export type VisualLibrary = (typeof VISUAL_LIBRARIES)[number];

/** Per-visual caps (docs/reading/1007 工具与保存). */
export const VISUAL_CODE_MAX_BYTES = 32 * 1024;
export const VISUAL_DATA_MAX_BYTES = 16 * 1024;
export const VISUAL_STEPS_MAX = 16;
export const VISUAL_STATE_MAX_BYTES = 4 * 1024;

/** Precheck viewports: two widths, two themes. */
export const PRECHECK_WIDTHS = [320, 680] as const;
export const PRECHECK_THEMES = ["light", "dark"] as const;
/** First draft plus at most this many revisions. */
export const VISUAL_MAX_REVISIONS = 2;
/** Initial time budget for one precheck run. */
export const PRECHECK_BUDGET_MS = 6000;

/** Live budget for one chat page (docs/reading/1007 帧与布局). */
export const LIVE_FRAMES_MAX = 2;
export const LIVE_WEBGL_MAX = 1;
export const PIXEL_RATIO_MAX = 2;
export const OFFSCREEN_UNLOAD_MS = 1000;

export type VisualTheme = (typeof PRECHECK_THEMES)[number];

/** The theme colors handed to a frame, as resolved CSS color strings. */
export interface VisualColors {
  bg: string;
  fg: string;
  muted: string;
  line: string;
  accent: string;
}

/** What the host tells the visual about where it is drawn. CSS px. */
export interface VisualViewport {
  width: number;
  height: number;
  pixelRatio: number;
  theme: VisualTheme;
  colors: VisualColors;
  reducedMotion: boolean;
}

export type VisualParamValue = string | number | boolean | null;

/** Live semantic state reported by a mounted visual or restored by the host. */
export interface VisualSemanticState {
  stepId?: string;
  params?: Record<string, VisualParamValue>;
  selectedObject?: string;
  observation?: string;
  progress?: number;
  highlight?: string;
}

/** One structured step in a guided walkthrough ("带我走一遍"). */
export interface VisualGuidedStep {
  id: string;
  title?: string;
  narration: string;
  seek?: number;
  state?: VisualSemanticState;
  highlight?: string;
  takeaway: string;
}

/**
 * What the model's code is. `code` defines a global
 * `mount({ root, data, libs, viewport, initialState?, reportState? })`; `mount` may return
 * `{ resize?(viewport), seek?(t), setState?(state), getState?(), dispose?() }`, where `t` is a progress in 0..1.
 * `libs` holds the requested libraries by name (`libs.d3`, `libs.THREE`,
 * `libs.katex`).
 */
export interface VisualSpec {
  code: string;
  libraries: VisualLibrary[];
  caption: string;
  summary: string;
  /** Resolved by the host from the call's sourceRefs; never typed by the model. */
  data: unknown;
  /** Optional guided explanation steps synchronized with the visual state. */
  steps?: VisualGuidedStep[];
}

/** A source the host resolved for display beside the visual (e.g. "p.17"). */
export interface VisualSource {
  ref: string;
  label: string;
}

/** A static image of the first frame, kept as visuals/<hash>.png. */
export interface VisualSnapshotRef {
  hash: string;
  width: number;
  height: number;
}

/**
 * The versioned body the receipt carries (link kind "visual"). Stored in the
 * reply's ThreadMessage and synced with it.
 */
export interface VisualBody {
  runtime: number;
  id: string;
  spec: VisualSpec;
  sources: VisualSource[];
  libVersions: Partial<Record<VisualLibrary, string>>;
  snapshot?: VisualSnapshotRef;
}

/** One problem the precheck found, phrased so the model can fix it. */
export interface PrecheckIssue {
  code:
    | "runtime-error"
    | "mount-missing"
    | "timeout"
    /** The app could not run the check (e.g. it went to the background). */
    | "host-unavailable"
    | "empty-frame"
    | "non-finite"
    | "out-of-bounds"
    | "overlap"
    | "no-visible-change"
    | "too-large";
  message: string;
  /** Source line in `code`, when known. */
  line?: number;
  /** An element id or a short selector, when known. */
  element?: string;
  viewport: { width: number; theme: VisualTheme };
  /** The step / progress / control state it happened at, when relevant. */
  at?: string;
  rect?: { x: number; y: number; width: number; height: number };
  /** How far past the safe area, CSS px. */
  overflow?: number;
}

export interface PrecheckResult {
  ok: boolean;
  issues: PrecheckIssue[];
  /** The first frame at the widest light viewport, when the run got that far. */
  snapshot?: { bytes: Uint8Array; width: number; height: number };
}

/** The precheck as the tool calls it. */
export type Precheck = (spec: VisualSpec, options?: { signal?: AbortSignal }) => Promise<PrecheckResult>;

/** Messages between a frame and its host (event.source checked, schema checked). */
export type HostToFrame =
  | { type: "init"; session: string; spec: VisualSpec; viewport: VisualViewport; initialState?: VisualSemanticState }
  | { type: "viewport"; session: string; viewport: VisualViewport }
  | { type: "seek"; session: string; t: number }
  | { type: "state"; session: string; state: VisualSemanticState }
  | { type: "capture"; session: string }
  | { type: "probe"; session: string; actions: ProbeAction[] }
  | { type: "dispose"; session: string };

export type ProbeAction =
  | { kind: "seek"; t: number }
  | { kind: "wait"; ms: number }
  | { kind: "measure"; label: string }
  | { kind: "input"; selector: string; value: number | string }
  | { kind: "click"; selector: string };

export type ProbeControl = { selector: string } & ({ values: (number | string)[] } | { click: true });

/** Available seek and control states, discovered after the frame mounts. */
export interface ProbeInventory {
  seek: boolean;
  /** Optional normalized step boundaries. */
  steps?: number[];
  controls?: ProbeControl[];
}

export interface MeasuredItem {
  id: string;
  kind: "text" | "mark" | "control";
  rect: { x: number; y: number; width: number; height: number };
  /** Effective on-screen size in CSS pixels, including SVG scaling. */
  fontSize?: number;
  /** Model source line, if specified by data-viz-line. */
  line?: number;
  /** Intentional intersection, specified by data-viz-overlap="allow". */
  allowOverlap?: boolean;
}

/** One measurement of what is drawn, taken inside the frame. */
export interface FrameMeasure {
  label: string;
  /** Readable things (text, labels, marks) with their on-screen boxes. */
  items: MeasuredItem[];
  /** Whether anything was painted at all. */
  painted: boolean;
  /** Non-finite numbers found in SVG attributes or canvas draw calls. */
  nonFinite: number;
  /** A cheap fingerprint of the frame, to tell whether a step changed anything. */
  fingerprint: string;
}

export type VisualStateSource = "user" | "program";

export type FrameToHost =
  | { type: "ready"; session: string; height?: number; probe?: ProbeInventory; state?: VisualSemanticState }
  | { type: "state"; session: string; state: VisualSemanticState; source: VisualStateSource }
  | { type: "error"; session: string; message: string; line?: number; code?: "mount-missing" }
  | { type: "measured"; session: string; measures: FrameMeasure[] }
  | { type: "captured"; session: string; png: string; width: number; height: number }
  | { type: "disposed"; session: string };
