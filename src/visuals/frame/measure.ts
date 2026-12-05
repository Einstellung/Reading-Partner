import type { FrameMeasure, MeasuredItem, ProbeControl, ProbeInventory } from "../contract";

const MARKS = "path,rect,circle,ellipse,line,polyline,polygon,image,use,canvas,img,meter,progress";
const CONTROLS = "button,input,select,textarea,a[href],[role=button],[role=slider],[role=checkbox]";
const SVG_NUMBERS = /^(x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|d|points|transform|viewBox|offset|dx|dy|rotate|stroke-width|stroke-dasharray|stroke-dashoffset|opacity|fill-opacity|stroke-opacity|pathLength)$/i;
const INVALID_NUMBER = /(?:^|[^a-z])(?:NaN|[+-]?Infinity)(?=$|[^a-z])/gi;

export function monitorCanvasNumbers() {
  let failures = 0;
  function wrap(prototype: object, names: string[]) {
    for (const name of names) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      if (typeof descriptor?.value !== "function") continue;
      const original = descriptor.value;
      Object.defineProperty(prototype, name, {
        ...descriptor,
        value(this: unknown, ...args: unknown[]) {
          failures += args.filter((arg) => typeof arg === "number" && !Number.isFinite(arg)).length;
          return Reflect.apply(original, this, args);
        },
      });
    }
  }
  const path = ["moveTo", "lineTo", "bezierCurveTo", "quadraticCurveTo", "arc", "arcTo", "ellipse", "rect", "roundRect"];
  wrap(CanvasRenderingContext2D.prototype, [...path,
    "fillRect", "strokeRect", "clearRect", "drawImage", "fillText", "strokeText", "putImageData", "createImageData",
    "getImageData", "translate", "rotate", "scale", "transform", "setTransform", "createLinearGradient",
    "createRadialGradient", "createConicGradient", "isPointInPath", "isPointInStroke",
  ]);
  if (typeof Path2D !== "undefined") wrap(Path2D.prototype, path);
  return () => {
    const count = failures;
    failures = 0;
    return count;
  };
}

function visible(element: Element): boolean {
  if (element.closest("defs,clipPath,mask,marker,pattern,symbol,style,script,template,option,.katex-mathml")) return false;
  const style = getComputedStyle(element);
  if (style.visibility !== "visible") return false;
  for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    if (style.display === "none" || Number(style.opacity) === 0) return false;
  }
  return true;
}

function selector(root: HTMLElement, element: Element): string {
  if (element.id) {
    const id = `#${CSS.escape(element.id)}`;
    if (root.querySelectorAll(id).length === 1) return id;
  }
  const path = [];
  for (let node: Element | null = element; node && node !== root; node = node.parentElement) {
    const siblings = node.parentElement?.children;
    const position = siblings ? Array.from(siblings).indexOf(node) + 1 : 1;
    path.unshift(`${CSS.escape(node.localName)}:nth-child(${position})`);
  }
  return `:scope > ${path.join(" > ")}`;
}

export function inspectProbeControls(root: HTMLElement, seek: boolean): ProbeInventory {
  const controls: ProbeControl[] = [];
  for (const element of root.querySelectorAll(CONTROLS)) {
    if (!visible(element) || !element.getClientRects().length ||
        element.closest(':disabled,[aria-disabled="true"],[inert]')) continue;
    const target = selector(root, element);
    if (element instanceof HTMLSelectElement) {
      const values = [...element.options].filter((option) => !option.closest(":disabled")).map((option) => option.value);
      if (values.length > 1) controls.push({ selector: target, values });
    } else if (element instanceof HTMLInputElement && (element.type === "range" || element.type === "number")) {
      const min = element.min ? Number(element.min) : element.type === "range" ? 0 : NaN;
      const max = element.max ? Number(element.max) : element.type === "range" ? 100 : NaN;
      if (Number.isFinite(min) && Number.isFinite(max) && max > min) controls.push({ selector: target, values: [min, max] });
    } else if (element.matches('button, input[type=button], input[type=checkbox], input[type=radio]:not(:checked), [role=button], [role=checkbox]')) {
      controls.push({ selector: target, click: true });
    }
  }
  return { seek, controls };
}

function svgRect(element: SVGGraphicsElement, matrix: DOMMatrix): DOMRect {
  const { x, y, width, height } = element.getBBox();
  const points = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([x, y]) =>
    new DOMPoint(x, y).matrixTransform(matrix));
  const minX = Math.min(...points.map((point) => point.x));
  const maxX = Math.max(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const maxY = Math.max(...points.map((point) => point.y));
  return new DOMRect(minX, minY, maxX - minX, maxY - minY);
}

function canvasSignature(canvas: HTMLCanvasElement): string {
  if (!canvas.width || !canvas.height) return "";
  const sample = document.createElement("canvas");
  sample.width = sample.height = 16;
  const context = sample.getContext("2d");
  if (!context) return "";
  context.drawImage(canvas, 0, 0, sample.width, sample.height);
  const { data } = context.getImageData(0, 0, sample.width, sample.height);
  return data.some((value, index) => index % 4 === 3 && value > 0) ? sample.toDataURL() : "";
}

function fingerprint(values: string[]): string {
  let hash = 2166136261;
  for (const value of values) {
    for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  }
  return (hash >>> 0).toString(16);
}

function hasColor(color: string): boolean {
  return color !== "none" && color !== "transparent" && color !== "rgba(0, 0, 0, 0)";
}

export function measureFrame(root: HTMLElement, label: string, drawFailures: number): FrameMeasure {
  const items: FrameMeasure["items"] = [];
  const signals: string[] = [];
  let nonFinite = drawFailures;
  let painted = false;
  const measure = (element: Element, kind: MeasuredItem["kind"], rect: DOMRect, fontSize?: number) => {
    const { x, y, width, height } = rect;
    if (![x, y, width, height].every(Number.isFinite)) {
      nonFinite++;
      return;
    }
    if (width === 0 && height === 0) return;
    const id = selector(root, element);
    const line = Number(element.getAttribute("data-viz-line"));
    items.push({
      id, kind, rect: { x, y, width, height }, fontSize,
      line: Number.isSafeInteger(line) && line > 0 ? line : undefined,
      allowOverlap: element.getAttribute("data-viz-overlap") === "allow" || undefined,
    });
    signals.push(`${id}:${x},${y},${width},${height}`);
  };

  for (const element of root.querySelectorAll("*")) {
    if (element instanceof SVGElement) {
      for (const { name, value } of element.attributes) {
        if (SVG_NUMBERS.test(name)) nonFinite += [...value.matchAll(INVALID_NUMBER)].length;
      }
    }
    if (!visible(element)) continue;
    const style = getComputedStyle(element);
    const matrix = element instanceof SVGGraphicsElement ? element.getScreenCTM() : null;
    const rect = element instanceof SVGGraphicsElement && matrix ? svgRect(element, matrix) : element.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) continue;
    const control = element.matches(CONTROLS);
    const svgText = element instanceof SVGTextElement;
    const mark = element.matches(MARKS);
    if (control || svgText || mark) {
      const fontSize = control || svgText ? parseFloat(style.fontSize) * (matrix ? Math.hypot(matrix.c, matrix.d) : 1) : undefined;
      measure(element, control ? "control" : svgText ? "text" : "mark", rect, fontSize);
    }

    const appearance = [style.color, style.fill, style.stroke, style.strokeWidth, style.opacity,
      style.backgroundColor, style.backgroundImage, style.borderColor, style.transform];
    if (element instanceof HTMLCanvasElement) {
      const sample = canvasSignature(element);
      if (sample) painted = true;
      signals.push(sample);
    } else if (element instanceof SVGGraphicsElement && (svgText || mark)) {
      painted ||= (hasColor(style.fill) && Number(style.fillOpacity) !== 0 && rect.width > 0 && rect.height > 0) ||
        (hasColor(style.stroke) && Number(style.strokeOpacity) !== 0 && parseFloat(style.strokeWidth) > 0);
      signals.push(element.outerHTML, ...appearance);
    } else {
      const border = parseFloat(style.borderTopWidth) + parseFloat(style.borderRightWidth) +
        parseFloat(style.borderBottomWidth) + parseFloat(style.borderLeftWidth);
      painted ||= control || (element instanceof HTMLImageElement && element.naturalWidth > 0) ||
        hasColor(style.backgroundColor) || style.backgroundImage !== "none" || (border > 0 && hasColor(style.borderColor));
      signals.push(...appearance);
    }
  }

  const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = text.nextNode(); node; node = text.nextNode()) {
    const element = node.parentElement;
    if (!element || element instanceof SVGElement || !node.textContent?.trim() || !visible(element)) continue;
    const { color, fontSize } = getComputedStyle(element);
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      painted ||= rect.width > 0 && rect.height > 0 && hasColor(color);
      if (!element.closest(CONTROLS)) measure(element, "text", rect, parseFloat(fontSize));
      signals.push(node.textContent);
    }
  }
  return { label, items, painted, nonFinite, fingerprint: fingerprint(signals) };
}
