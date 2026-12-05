import type { FrameMeasure, PrecheckIssue, ProbeAction, VisualViewport } from "../contract";

type Control = { selector: string } & ({ values: (number | string)[] } | { click: true });

/** The frame can send this under ready.probe. `seek` reports the mount hook,
 * steps are normalized to [0, 1], and control selectors target native inputs
 * or click targets. A values list gives the control states worth probing. */
export interface ProbeInventory {
  seek: boolean;
  steps?: number[];
  controls?: Control[];
}

type Rect = FrameMeasure["items"][number]["rect"];
type MeasuredItem = FrameMeasure["items"][number] & {
  /** Effective on-screen size in CSS pixels, including any SVG scaling. */
  fontSize?: number;
  /** Model source location, e.g. from data-viz-line. */
  line?: number;
  /** Intentional intersections, e.g. a grid or mask with data-viz-overlap="allow". */
  allowOverlap?: boolean;
};

export type MeasuredFrame = Omit<FrameMeasure, "items"> & { items: MeasuredItem[] };

interface ChangeCheck {
  labels: string[];
  element?: string;
}

interface ProbePlan {
  actions: ProbeAction[];
  changes: ChangeCheck[];
}

// Reproduce interactions without always favoring the first control in DOM order.
function controlOrder(controls: Control[]): Control[] {
  const ordered = [...controls];
  let seed = 0x1007;
  for (let index = ordered.length - 1; index > 0; index--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const swap = seed % (index + 1);
    [ordered[index], ordered[swap]] = [ordered[swap], ordered[index]];
  }
  return ordered;
}

export function planProbe(inventory?: ProbeInventory): ProbePlan {
  const actions: ProbeAction[] = [{ kind: "measure", label: "initial" }];
  const changes: ChangeCheck[] = [];
  if (!inventory || inventory.seek) {
    const boundaries = [...new Set([0, ...(inventory?.steps ?? []), 1])].sort((a, b) => a - b);
    const times = boundaries.flatMap((time, index) => index === 0
      ? [time]
      : [boundaries[index - 1] + (time - boundaries[index - 1]) / 2, time]);
    const labels = times.map((time) => `t=${time}`);
    times.forEach((time, index) => actions.push({ kind: "seek", t: time }, { kind: "measure", label: labels[index] }));
    if (inventory?.seek) changes.push({ labels });
  }

  const controls = controlOrder(inventory?.controls ?? []);
  if (inventory?.seek && controls.length) actions.push({ kind: "seek", t: 0 });
  controls.forEach((control, index) => {
    const prefix = `control ${index + 1} (${control.selector})`;
    if ("click" in control) {
      const labels = [`${prefix} before click`, `${prefix} after click`];
      actions.push({ kind: "measure", label: labels[0] }, { kind: "click", selector: control.selector }, { kind: "measure", label: labels[1] });
      changes.push({ labels, element: control.selector });
      return;
    }
    const values = [...new Set(control.values)];
    const labels = values.map((value, valueIndex) => `${prefix} [${valueIndex + 1}]=${JSON.stringify(value)}`);
    values.forEach((value, valueIndex) => actions.push(
      { kind: "input", selector: control.selector, value }, { kind: "measure", label: labels[valueIndex] },
    ));
    if (labels.length > 1) changes.push({ labels, element: control.selector });
  });
  return { actions, changes };
}

const SAFE_AREA = 16;
const MIN_FONT_SIZE = 14;

function isFiniteRect(rect: Rect): boolean {
  return [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite);
}

function intersection(left: Rect, right: Rect): Rect | undefined {
  const x = Math.max(left.x, right.x);
  const y = Math.max(left.y, right.y);
  const width = Math.min(left.x + left.width, right.x + right.width) - x;
  const height = Math.min(left.y + left.height, right.y + right.height) - y;
  const smallerArea = Math.min(left.width * left.height, right.width * right.height);
  if (width >= 2 && height >= 2 && width * height >= smallerArea * 0.25) return { x, y, width, height };
}

export function checkMeasures(
  viewport: Pick<VisualViewport, "width" | "height" | "theme">,
  measures: MeasuredFrame[],
  changes: ChangeCheck[] = [],
): PrecheckIssue[] {
  const issues: PrecheckIssue[] = [];
  const seen = new Set<string>();
  const where = { width: viewport.width, theme: viewport.theme };
  const at = (label: string) => (issue: Omit<PrecheckIssue, "viewport" | "at">) => {
    const key = JSON.stringify([issue.code, issue.element, issue.message]);
    if (seen.has(key)) return;
    seen.add(key);
    issues.push({ ...issue, viewport: where, at: label });
  };

  for (const measure of measures) {
    const issue = at(measure.label);
    if (!measure.painted) issue({ code: "empty-frame", message: "The frame did not paint visible content." });
    if (measure.nonFinite > 0) {
      issue({ code: "non-finite", message: `The frame used ${measure.nonFinite} non-finite drawing value(s).` });
    }
    const readable: MeasuredItem[] = [];
    for (const item of measure.items) {
      const { id: element, line, rect, fontSize, kind } = item;
      if (!isFiniteRect(rect) || (fontSize !== undefined && !Number.isFinite(fontSize))) {
        issue({ code: "non-finite", message: "An item has a non-finite measurement.", element, line });
        continue;
      }
      if (rect.width < 0 || rect.height < 0 || (rect.width === 0 && rect.height === 0)) continue;
      const overflow = Math.max(SAFE_AREA - rect.x, SAFE_AREA - rect.y,
        rect.x + rect.width - (viewport.width - SAFE_AREA), rect.y + rect.height - (viewport.height - SAFE_AREA));
      if (overflow > 0.01) {
        issue({ code: "out-of-bounds", message: "Keep this item inside the 16 CSS px safe area.", element, line, rect, overflow });
      }
      if ((kind === "text" || kind === "control") && fontSize !== undefined && fontSize < MIN_FONT_SIZE) {
        // The contract has no separate issue code for the lower font-size bound.
        issue({ code: "out-of-bounds", message: `Use at least 14 CSS px text. This item is ${fontSize} CSS px.`, element, line, rect });
      }
      if (!item.allowOverlap) readable.push(item);
    }

    readable.sort((a, b) => a.rect.x - b.rect.x);
    readable.forEach((item, index) => {
      for (let next = index + 1; next < readable.length; next++) {
        const other = readable[next];
        if (other.rect.x >= item.rect.x + item.rect.width) break;
        if (item.kind !== other.kind || item.id === other.id) continue;
        const overlap = intersection(item.rect, other.rect);
        if (overlap) {
          issue({ code: "overlap", message: `This ${item.kind} overlaps ${other.id}.`, element: item.id, line: item.line, rect: overlap });
        }
      }
    });
  }

  const fingerprints = new Map(measures.map(({ label, fingerprint }) => [label, fingerprint]));
  for (const { labels, element } of changes) {
    const states = labels.map((label) => fingerprints.get(label));
    if (states[0] === undefined || !states.every((state) => state === states[0])) continue;
    const from = labels[0];
    const to = labels[labels.length - 1];
    at(to)({
      code: "no-visible-change",
      message: element ? `The visual did not change from ${from} to ${to}.` : `Seeking from ${from} to ${to} did not change the visual.`,
      element,
    });
  }
  return issues;
}
