import type { VisualGuidedStep, VisualSpec } from "../contract";

/**
 * Exact 16-point centered 2D cloud whose sample covariance is literally diag(10, 2):
 * two concentric 8-point ellipses with radii r1 = 0.6 and r2 = sqrt(1.64), so
 * mean(r^2) = 1 and (1/16) sum x_i^2 = 10, (1/16) sum y_i^2 = 2, sum x_i y_i = 0.
 */
function buildExactCloud(lambda1: number, lambda2: number): [number, number][] {
  const pts: [number, number][] = [];
  const rings = [0.6, Math.sqrt(1.64)];
  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const r = rings[rIdx];
    const offset = rIdx === 0 ? 0 : Math.PI / 8;
    for (let k = 0; k < 8; k++) {
      const a = offset + (k * Math.PI) / 4;
      pts.push([
        Number((r * Math.sqrt(2 * lambda1) * Math.cos(a)).toFixed(4)),
        Number((r * Math.sqrt(2 * lambda2) * Math.sin(a)).toFixed(4)),
      ]);
    }
  }
  return pts;
}

export const VARIANCE_DATA = {
  lambda1: 10,
  lambda2: 2,
  totalVariance: 12,
  points: buildExactCloud(10, 2),
};

/** Exact projected variance along angleDeg and its orthogonal companion. */
export function computeProjectedVariance(lambda1: number, lambda2: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  const c2 = Math.cos(rad) ** 2;
  const s2 = Math.sin(rad) ** 2;
  const projected = lambda1 * c2 + lambda2 * s2;
  const orthogonal = lambda1 * s2 + lambda2 * c2;
  return {
    angleDeg,
    projected: Number(projected.toFixed(2)),
    orthogonal: Number(orthogonal.toFixed(2)),
    total: Number((projected + orthogonal).toFixed(2)),
  };
}

export const VARIANCE_STEPS: VisualGuidedStep[] = [
  {
    id: "fixed-cloud",
    title: "点云本身不动",
    narration: "先看左边的点云。主方向特征值是 10，次方向是 2。接下来无论我们怎么旋转坐标轴，点云里没有任何一个点会移动。",
    seek: 0,
    highlight: "静止点云（λ₁=10, λ₂=2）",
    state: {
      stepId: "fixed-cloud",
      progress: 0,
      highlight: "静止点云（λ₁=10, λ₂=2）",
      selectedObject: "point-cloud",
      params: { angleDeg: 0, projectedVariance: 10, orthogonalVariance: 2, totalVariance: 12 },
      observation: "0° 时沿 u 方向投影方差 = 10.00，正交方向 u⊥ = 2.00，总方差 Tr(Σ) = 12.00。",
    },
    takeaway: "旋转只是更换观察角度，原始数据点云完全静止。",
  },
  {
    id: "rotate-projected",
    title: "单方向投影方差变化",
    narration: "现在把方向角旋到 53.1 度。沿方向 u 的投影方差从 10 降到了 4.88。注意：4.88 只是这一个方向上的投影方差，不是总方差！",
    seek: 53.13 / 180,
    highlight: "单方向投影方差 uᵀΣu = 4.88",
    state: {
      stepId: "rotate-projected",
      progress: Number((53.13 / 180).toFixed(4)),
      highlight: "单方向投影方差 uᵀΣu = 4.88",
      selectedObject: "projected-bar",
      params: { angleDeg: 53.1, projectedVariance: 4.88, orthogonalVariance: 7.12, totalVariance: 12 },
      observation: "方向 53.1° 时单方向投影方差 uᵀΣu = 4.88（在 2 与 10 之间），而非总方差。",
    },
    takeaway: "4.88 是单方向 u 的投影方差 uᵀΣu，会随角度在 λ₂=2 与 λ₁=10 之间变化。",
  },
  {
    id: "orthogonal-balance",
    title: "方差转移到正交轴",
    narration: "那减少的方差去哪了？看中间这根正交方向 u⊥ 的方差条，它同步升到了 7.12。一个方向变小，正交方向就等量补上。",
    seek: 53.13 / 180,
    highlight: "正交方向投影方差 u⊥ᵀΣu⊥ = 7.12",
    state: {
      stepId: "orthogonal-balance",
      progress: Number((53.13 / 180).toFixed(4)),
      highlight: "正交方向投影方差 u⊥ᵀΣu⊥ = 7.12",
      selectedObject: "orthogonal-bar",
      params: { angleDeg: 53.1, projectedVariance: 4.88, orthogonalVariance: 7.12, totalVariance: 12 },
      observation: "u 方向降到 4.88 的同时，正交方向 u⊥ 升到 7.12，两者严格互补。",
    },
    takeaway: "旋转正交轴只是重新分配两个正交方向的方差，不会凭空损失信息。",
  },
  {
    id: "invariant-trace",
    title: "总方差 Tr(Σ) 恒定",
    narration: "看最底下的总方差条：4.88 加上 7.12 始终等于 12，也就是 λ₁ 加 λ₂ 等于协方差矩阵的迹 Tr(Σ)。你可以自己拖动滑块验证它纹丝不动。",
    seek: 0.5,
    highlight: "总方差 Tr(Σ) = 12.00（恒定不变）",
    state: {
      stepId: "invariant-trace",
      progress: 0.5,
      highlight: "总方差 Tr(Σ) = 12.00（恒定不变）",
      selectedObject: "total-variance-bar",
      params: { angleDeg: 90, projectedVariance: 2, orthogonalVariance: 10, totalVariance: 12 },
      observation: "即使转到 90°（uᵀΣu=2.00, u⊥ᵀΣu⊥=10.00），总方差 Tr(Σ) = 12.00 始终守恒。",
    },
    takeaway: "总方差 Tr(Σ) = uᵀΣu + u⊥ᵀΣu⊥ = λ₁ + λ₂ = 12，在任意正交换基下严格不变。",
  },
];

const CODE = `
function mount({ root, data, viewport, initialState, reportState }) {
  const model = Array.isArray(data) && data[0] && data[0].value ? data[0].value : data;
  const l1 = model.lambda1;
  const l2 = model.lambda2;
  const total = l1 + l2;
  const points = model.points;

  root.innerHTML = \`
    <style>
      .pv {
        box-sizing: border-box; padding: 16px; width: 100%; height: 100%;
        display: flex; flex-direction: column; gap: 8px;
        background: var(--viz-bg); color: var(--viz-fg);
        font: 14px/1.35 system-ui, sans-serif;
      }
      .pv-stage { flex: 1; min-height: 120px; }
      .pv-stage svg { display: block; width: 100%; height: 100%; }
      .pv-ctrl {
        display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
      }
      .pv-ctrl input[type="range"] { flex: 1; min-width: 110px; min-height: 44px; margin: 0; }
      .pv-readout { font-variant-numeric: tabular-nums; font-size: 14px; color: var(--viz-muted); }
    </style>
    <div class="pv">
      <div class="pv-stage"><svg role="img" aria-label="投影方差与总方差守恒对照图"></svg></div>
      <label class="pv-ctrl">
        <span>旋转角 θ</span>
        <input id="angle-slider" type="range" min="0" max="180" step="0.1" value="0" aria-label="投影方向角度">
        <span class="pv-readout"></span>
      </label>
    </div>\`;

  const svg = root.querySelector("svg");
  const slider = root.querySelector("#angle-slider");
  const readout = root.querySelector(".pv-readout");
  const NS = "http://www.w3.org/2000/svg";

  let angleDeg = 0;
  let stepId = "fixed-cloud";
  let highlight = "静止点云（λ₁=10, λ₂=2）";
  let selectedObject = "point-cloud";
  let view = viewport;

  function el(tag, attrs, text) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function stats(deg) {
    const rad = (deg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const proj = l1 * c * c + l2 * s * s;
    const orth = l1 * s * s + l2 * c * c;
    return {
      c, s,
      proj: Number(proj.toFixed(2)),
      orth: Number(orth.toFixed(2)),
      total: Number((proj + orth).toFixed(2)),
    };
  }

  function currentState() {
    const st = stats(angleDeg);
    return {
      stepId,
      progress: Number((angleDeg / 180).toFixed(4)),
      highlight,
      selectedObject,
      params: {
        angleDeg: Number(angleDeg.toFixed(1)),
        projectedVariance: st.proj,
        orthogonalVariance: st.orth,
        totalVariance: st.total,
      },
      observation: "方向 " + angleDeg.toFixed(1) + "° 时单方向投影方差 uᵀΣu = " + st.proj.toFixed(2)
        + "，正交方向 u⊥ᵀΣu⊥ = " + st.orth.toFixed(2)
        + "；总方差 Tr(Σ) = " + st.total.toFixed(2) + " 保持不变。",
    };
  }

  function render() {
    const w = Math.max(280, Math.round(svg.clientWidth || (view.width - 32)));
    const h = Math.max(120, Math.round(svg.clientHeight || (view.height - 92)));
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.replaceChildren();

    const st = stats(angleDeg);
    const narrow = w < 420;
    const plotW = narrow ? Math.round(w * 0.44) : Math.round(w * 0.48);
    const cx = plotW / 2;
    const cy = h / 2;
    const scale = Math.min((plotW - 24) / 14, (h - 24) / 10);

    // Rotating orthogonal axes u and u_perp
    const axisR = Math.min(plotW, h) * 0.42;
    svg.append(
      el("line", {
        x1: cx - st.c * axisR, y1: cy + st.s * axisR,
        x2: cx + st.c * axisR, y2: cy - st.s * axisR,
        stroke: "var(--viz-accent)", "stroke-width": 2.5, "data-viz-overlap": "allow",
      }),
      el("line", {
        x1: cx + st.s * axisR, y1: cy + st.c * axisR,
        x2: cx - st.s * axisR, y2: cy - st.c * axisR,
        stroke: "var(--viz-muted)", "stroke-width": 1.6, "stroke-dasharray": "4 3", "data-viz-overlap": "allow",
      }),
    );

    // Fixed point cloud (never moves) + projection ticks on u
    for (const [px, py] of points) {
      const sx = cx + px * scale;
      const sy = cy - py * scale;
      const dot = px * st.c + py * st.s;
      const jx = cx + dot * st.c * scale;
      const jy = cy - dot * st.s * scale;
      svg.append(
        el("line", { x1: sx, y1: sy, x2: jx, y2: jy, stroke: "var(--viz-line)", "stroke-width": 0.9, opacity: 0.7, "data-viz-overlap": "allow" }),
        el("circle", { cx: sx, cy: sy, r: 3, fill: "var(--viz-fg)", opacity: 0.85, "data-viz-overlap": "allow" }),
      );
    }

    // Bars on right: explicitly separate single-direction projected variance vs invariant total variance
    const bx = plotW + 10;
    const bw = Math.max(90, w - bx - 8);
    const rowH = Math.max(36, Math.floor((h - 8) / 3));
    const barH = 10;

    const bars = [
      { id: "projected-bar", label: "投影 uᵀΣu: " + st.proj.toFixed(2), val: st.proj, color: "var(--viz-accent)", stacked: false },
      { id: "orthogonal-bar", label: "正交 u⊥ᵀΣu⊥: " + st.orth.toFixed(2), val: st.orth, color: "var(--viz-muted)", stacked: false },
      { id: "total-variance-bar", label: "总方差 Tr(Σ): " + st.total.toFixed(2) + " (不变)", val: st.total, color: "var(--viz-fg)", stacked: true },
    ];

    bars.forEach((b, i) => {
      const y = 16 + i * rowH;
      const active = selectedObject === b.id;
      svg.append(
        el("text", {
          x: bx, y, fill: active ? "var(--viz-accent)" : "var(--viz-fg)",
          "font-size": 14, "font-weight": active || b.stacked ? 600 : 400,
        }, b.label),
        el("rect", { x: bx, y: y + 6, width: bw, height: barH, rx: 4, fill: "var(--viz-line)", opacity: 0.4, "data-viz-overlap": "allow" }),
      );
      if (b.stacked) {
        const w1 = (st.proj / total) * bw;
        const w2 = Math.max(0, bw - w1);
        svg.append(
          el("rect", { x: bx, y: y + 6, width: w1, height: barH, rx: 4, fill: "var(--viz-accent)", "data-viz-overlap": "allow" }),
          el("rect", { x: bx + w1, y: y + 6, width: w2, height: barH, rx: 4, fill: "var(--viz-muted)", "data-viz-overlap": "allow" }),
        );
      } else {
        svg.append(
          el("rect", { x: bx, y: y + 6, width: (b.val / total) * bw, height: barH, rx: 4, fill: b.color, "data-viz-overlap": "allow" }),
        );
      }
    });

    slider.value = String(Number(angleDeg.toFixed(1)));
    readout.textContent = "θ=" + angleDeg.toFixed(1) + "° · 示例";
  }

  function applyState(state) {
    if (!state) return;
    if (state.params && typeof state.params.angleDeg === "number" && Number.isFinite(state.params.angleDeg)) {
      angleDeg = Math.min(180, Math.max(0, state.params.angleDeg));
    } else if (typeof state.progress === "number" && Number.isFinite(state.progress)) {
      angleDeg = Math.min(180, Math.max(0, state.progress * 180));
    }
    if (typeof state.stepId === "string") stepId = state.stepId;
    if (typeof state.highlight === "string") highlight = state.highlight;
    if (typeof state.selectedObject === "string") selectedObject = state.selectedObject;
    render();
  }

  function onInput() {
    angleDeg = Math.min(180, Math.max(0, Number(slider.value) || 0));
    selectedObject = "projected-bar";
    highlight = "单方向投影方差 uᵀΣu = " + stats(angleDeg).proj.toFixed(2);
    render();
    reportState(currentState(), "user");
  }

  slider.addEventListener("input", onInput);
  if (initialState) applyState(initialState);
  else render();
  reportState(currentState(), "program");

  return {
    seek(t) {
      angleDeg = Math.min(180, Math.max(0, t * 180));
      render();
      reportState(currentState(), "program");
    },
    setState(next) { applyState(next); reportState(currentState(), "program"); },
    getState: currentState,
    resize(next) { view = next; render(); },
    dispose() { slider.removeEventListener("input", onInput); root.replaceChildren(); },
  };
}
`.trim();

export const VARIANCE_INTERACTIVE_SPEC: VisualSpec = {
  code: CODE,
  libraries: [],
  caption: "投影方差 vs 总方差：单方向 uᵀΣu 变化，总方差 Tr(Σ)=12 守恒（示例）",
  summary: "旋转正交轴时，点云本身不动；单方向投影方差 uᵀΣu 在 2 与 10 之间变化，而正交两轴之和即总方差 Tr(Σ)=10+2=12 始终不变。",
  data: VARIANCE_DATA,
};

export const VARIANCE_GUIDED_SPEC: VisualSpec = {
  ...VARIANCE_INTERACTIVE_SPEC,
  steps: VARIANCE_STEPS,
};

export const VARIANCE_IMPROVED_TEXT = [
  "### 投影方差 vs 总方差：不要把单方向读数当成总方差",
  "",
  "设二维点云在主方向上的特征值为 $\\lambda_1 = 10$、$\\lambda_2 = 2$。无论怎么旋转正交坐标轴，**点云本身一个点都不移动**。",
  "",
  "- **单方向投影方差（会变）**：沿单位方向 $u(\\theta) = (\\cos\\theta, \\sin\\theta)$ 投影后，该方向的方差是 $u^T\\Sigma u = 10\\cos^2\\theta + 2\\sin^2\\theta$。当 $\\theta \\approx 53.1^\\circ$（$\\cos\\theta=0.6,\\sin\\theta=0.8$）时，这个数等于 **$4.88$**。",
  "- **正交方向互补（同步变）**：沿正交方向 $u_\\perp$ 的投影方差同时升到 $10\\sin^2\\theta + 2\\cos^2\\theta = 7.12$。",
  "- **总方差（严格守恒）**：总方差是所有正交方向方差之和，等于协方差矩阵的迹：",
  "$$\\mathrm{Tr}(\\Sigma) = u^T\\Sigma u + u_\\perp^T\\Sigma u_\\perp = 4.88 + 7.12 = 10 + 2 = 12$$",
  "",
  "记住这条边界：**随角度变化的 4.88 是单方向投影方差；恒定为 12 的才是总方差。**",
].join("\n");
