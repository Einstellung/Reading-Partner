import type { VisualSpec } from "../contract";
import { attention } from "./attention";
import { cube } from "./cube";
import { shear } from "./shear";

/** The guide text appended to the prompt where render_visual is mounted. */
export const VISUAL_GUIDE = `## Writing an explanatory visual

Use render_visual when a change in coordinates, values, or state helps explain the text. Pick one change or misconception. Show stable references first, then highlight what changes against them. Include only labels and controls that help read or manipulate the figure.

- Submit JavaScript defining \`function mount({root, data, libs, viewport}) { ... }\`. Draw inside \`root\` and return optional hooks \`{ resize(viewport), seek(t), dispose() }\`. \`seek(t)\` takes absolute progress from 0 to 1, in either direction. Mount renders a still first frame synchronously for the PNG placeholder and for reopening. Turn off automatic motion when \`viewport.reducedMotion\` is true.
- Use one deterministic state for steps, time, and controls. Each action updates that state and renders all views from it. Derive frames from absolute state, with no accumulated transforms, randomness, or wall clock in the render. Keep control nodes stable so a redraw preserves clicks, drag, and focus. Cancel loops and remove listeners on dispose. Keep exact node references for cleanup. ID prefixes can match unrelated nodes.
- Cite the host's sourceRefs for data from the book or a computation. Read resolved values from \`data\` and compute geometry, ticks, and displayed numbers together. Mark illustrative parameters visibly as “示例”. Format decimal labels at display time.
- Lay out the 320×240 CSS px frame first. Its 16 CSS px margins leave 288×208 CSS px. Reserve space for any in-frame caption and controls before sizing the plot. Reflow using viewport width and height on resize. Keep text at least 14 CSS px at actual display size. Let controls wrap and use native, labeled keyboard controls with visible focus and touch targets at least 44 CSS px. Put overlays in a relative container with absolute positioning. Keep noninteractive overlays pointer-transparent. Position SVG tspans explicitly for aligned text because repeated spaces collapse.
- To explain attention weights, draw a compact heatmap of colored cells with query tokens as rows and key tokens as columns. Use one labeled query selector to highlight the selected row and its percentages. For the 小猫追球 example, use (1,0), (1,1), (0,1) for both Q and K in the order 小猫, 追, 球. Compute row-wise softmax of the dot products scaled by 1/√2 and mark the chart “示例”. Put the derivation in the reply.
- Use only \`--viz-bg\`, \`--viz-fg\`, \`--viz-muted\`, \`--viz-line\`, and \`--viz-accent\` for colors. Canvas and WebGL need resolved strings from computed styles. Re-read the palette on resize. Keep a maximum of one Canvas and cap its pixel ratio at 2. The offline iframe has bundled \`libs.d3\`, \`libs.THREE\`, and \`libs.katex\` when requested. Use those objects directly and avoid imports, network calls, and external assets.
- With three.js r187, use \`libs.THREE.WebGLRenderer\`. Frame all states with a camera aimed at the scene and use consistent axis scales. Use unlit materials for diagrams or add lights for lit materials. Put coplanar surfaces at distinct depths or use polygonOffset to prevent flicker. On resize set renderer size and pixel ratio, set camera.aspect, update its projection, project visible anchors with \`vector.project(camera)\` into CSS pixels for DOM labels, and redraw. Use Timer for elapsed time (Clock is deprecated) and outputColorSpace for color management (outputEncoding was removed). Dispose controls, geometries, materials, and textures explicitly, then call renderer.dispose() and renderer.forceContextLoss().
- Precheck samples 320 and 680 CSS px in light and dark, including the initial frame, step boundaries, intermediate frames, and control extremes. It checks errors, empty frames, non-finite values, visible change, safe area overflow, and overlap. For intentional overlap, set \`data-viz-overlap="allow"\` on the overlapping marks only. On failure read the issue's code and message, reproduce its viewport.width, viewport.theme, and at (step/progress/control state), find the element selector or source line, and use rect and overflow (CSS px) to adjust the layout. The initial precheck budget is 6 seconds. Fix the cause and resubmit within the two revisions.`;

/** Runnable examples that follow the mount contract. */
export const VISUAL_EXAMPLES: { name: string; spec: VisualSpec }[] = [
  { name: "Linear shear", spec: shear },
  { name: "小猫追球", spec: attention },
  { name: "Unit cube shear", spec: cube },
];
