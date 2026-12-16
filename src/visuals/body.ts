import { isObject } from "../platform/std/json";
import {
  VISUAL_CODE_MAX_BYTES,
  VISUAL_DATA_MAX_BYTES,
  VISUAL_LIBRARIES,
  VISUAL_RUNTIME_VERSION,
  type VisualBody,
  type VisualGuidedStep,
  type VisualLibrary,
  type VisualSnapshotRef,
  type VisualSource,
} from "./contract";
import { isVisualGuidedSteps } from "./frame/protocol";

export const VISUAL_LIBRARY_VERSIONS = { d3: "7.9.2", three: "r187", katex: "0.17.0" } satisfies Record<VisualLibrary, string>;
export const VISUAL_REF = /^vs-[a-f0-9]{32}$/;
export const VISUAL_HASH = /^[a-f0-9]{32}$/;

const encoder = new TextEncoder();

export function visualText(value: unknown, maxBytes: number): value is string {
  return typeof value === "string" && value.length <= maxBytes && value.trim() !== "" && encoder.encode(value).length <= maxBytes;
}

export function visualLibraries(value: unknown): value is VisualLibrary[] {
  return Array.isArray(value) && value.length <= VISUAL_LIBRARIES.length &&
    value.every((name) => VISUAL_LIBRARIES.some((library) => library === name)) && new Set(value).size === value.length;
}

export function visualSourceRefs(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 &&
    value.every((ref) => typeof ref === "string" && VISUAL_REF.test(ref)) && new Set(value).size === value.length;
}

export function visualJson(value: unknown): string | null {
  try {
    const json = JSON.stringify(value, (_key, item: unknown) => {
      if (item === null || typeof item === "string" || typeof item === "boolean" ||
        (typeof item === "number" && Number.isFinite(item)) || (typeof item === "object" && item !== null)) {
        return item;
      }
      throw new Error("Visual data must be JSON.");
    });
    return json.length <= VISUAL_DATA_MAX_BYTES && encoder.encode(json).length <= VISUAL_DATA_MAX_BYTES ? json : null;
  } catch {
    return null;
  }
}

export function visualSteps(value: unknown): value is VisualGuidedStep[] {
  return isVisualGuidedSteps(value) && visualJson(value) !== null;
}

function isSource(value: unknown): value is VisualSource {
  return isObject(value) && typeof value.ref === "string" && VISUAL_REF.test(value.ref) &&
    typeof value.label === "string" && value.label.trim() !== "";
}

export function isVisualSnapshot(value: unknown): value is VisualSnapshotRef {
  return isObject(value) && typeof value.hash === "string" && VISUAL_HASH.test(value.hash) &&
    [value.width, value.height].every((side) => typeof side === "number" && Number.isInteger(side) && side > 0 && side <= 4096);
}

/** Validate synced receipts before offering their code to the frame. */
export function parseVisualBody(value: unknown): VisualBody | null {
  if (!isObject(value) || value.runtime !== VISUAL_RUNTIME_VERSION ||
    typeof value.id !== "string" || !/^v-[a-f0-9]{32}$/.test(value.id)) return null;
  const { spec, sources, libVersions, snapshot } = value;
  if (!isObject(spec) || !visualText(spec.code, VISUAL_CODE_MAX_BYTES) ||
    typeof spec.caption !== "string" || spec.caption.trim() === "" || typeof spec.summary !== "string" || spec.summary.trim() === "" ||
    !visualLibraries(spec.libraries) || !isObject(libVersions) || Object.keys(libVersions).length !== spec.libraries.length ||
    !spec.libraries.every((name) => libVersions[name] === VISUAL_LIBRARY_VERSIONS[name])) return null;
  if (!Array.isArray(sources) || sources.length === 0 ||
    !sources.every(isSource) || new Set(sources.map((source) => source.ref)).size !== sources.length) return null;
  if (!Array.isArray(spec.data) || spec.data.length !== sources.length || !visualJson(spec.data) ||
    !spec.data.every((entry, index) => isSource(entry) && entry.ref === sources[index].ref &&
      entry.label === sources[index].label && Object.prototype.hasOwnProperty.call(entry, "value"))) return null;
  if (spec.steps !== undefined && !visualSteps(spec.steps)) return null;
  if (snapshot !== undefined && !isVisualSnapshot(snapshot)) return null;
  return {
    runtime: value.runtime,
    id: value.id,
    spec: {
      code: spec.code,
      libraries: spec.libraries,
      caption: spec.caption,
      summary: spec.summary,
      data: spec.data,
      ...(spec.steps ? { steps: spec.steps } : {}),
    },
    sources: sources.map(({ ref, label }) => ({ ref, label })),
    libVersions,
    ...(snapshot ? { snapshot } : {}),
  };
}
