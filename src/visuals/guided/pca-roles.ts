import type { VisualGuidedStep, VisualSpec } from "../contract";

export const PCA_ROLES_DATA = {
  roles: [
    { id: "X", symbol: "X", what: "中心化后的原始数据", job: "被分析、被投影，本身位置不动" },
    { id: "Sigma", symbol: "Σ", what: "数据的协方差矩阵", job: "描述各方向分散度，只用来找主轴 U，不直接乘 X 换坐标" },
    { id: "U", symbol: "U", what: "Σ 的正交特征向量矩阵", job: "提供新的正交坐标轴（新尺子），用来算 Z = XU" },
    { id: "Lambda", symbol: "Λ", what: "对应的特征值对角阵", job: "记录各主方向的方差大小（λ₁=9, λ₂=1）" },
    { id: "Z", symbol: "Z", what: "新坐标下的数据", job: "换基后的坐标读数 Z = XU，点到原点距离不变" },
  ],
  presets: {
    rotated: {
      label: "斜向数据 (U=45°旋转)",
      Sigma: "[[5,4],[4,5]]",
      U: "45°正交旋转矩阵",
      Lambda: "diag(9, 1)",
      inputPoint: "(3, 1)",
      outputPoint: "(2.83, -1.41)",
      wrongSigmaPoint: "(19, 17)",
    },
    aligned: {
      label: "迁移检验 (U=I)",
      Sigma: "[[9,0],[0,1]]",
      U: "I = [[1,0],[0,1]]",
      Lambda: "diag(9, 1)",
      inputPoint: "(3, 1)",
      outputPoint: "(3, 1)",
      wrongSigmaPoint: "(27, 1)",
    },
  },
};

export const PCA_ROLES_STEPS: VisualGuidedStep[] = [
  {
    id: "role-X",
    title: "X：原始数据",
    narration: "先看同屏五个对象的起点 X。X 是中心化后的原始数据，整个 PCA 里它既是被分析的对象，也是最后被投影的对象，数据点本身在空间里不动。",
    seek: 0,
    highlight: "X（中心化原始数据）",
    state: {
      stepId: "role-X",
      progress: 0,
      highlight: "X（中心化原始数据）",
      selectedObject: "X",
      params: { preset: "rotated", selectedRole: "X", inputPoint: "(3, 1)", outputPoint: "(2.83, -1.41)" },
      observation: "X 是中心化后的原始数据，它是两条路线共同的起点。",
    },
    takeaway: "X 是数据本体：第一条路线从它身上找尺子，第二条路线拿尺子重新量它。",
  },
  {
    id: "role-Sigma",
    title: "Σ：协方差矩阵",
    narration: "第一条路线是找尺子：X 算出协方差矩阵 Σ。Σ 只负责描述各个方向的分散程度，帮我们找出主方向，千万别拿 Σ 直接去乘 X 当成换坐标！",
    seek: 0.25,
    highlight: "Σ（协方差矩阵：只找轴，不换坐标）",
    state: {
      stepId: "role-Sigma",
      progress: 0.25,
      highlight: "Σ（协方差矩阵：只找轴，不换坐标）",
      selectedObject: "Sigma",
      params: { preset: "rotated", selectedRole: "Sigma", Sigma: "[[5,4],[4,5]]", wrongSigmaPoint: "(19, 17)" },
      observation: "Σ 描述各方向分散程度；若误用 xΣ 会把 (3,1) 拉歪成 (19,17)。",
    },
    takeaway: "Σ 的职责是「描述方差并求解主轴」，不是做换基投影的矩阵。",
  },
  {
    id: "role-U-Lambda",
    title: "U 与 Λ：尺子与方差",
    narration: "对 Σ 做特征分解，同时得到两个东西：正交特征向量 U 是我们要找的新坐标轴，也就是新尺子；特征值 Λ 则告诉你每根主轴上的方差有多大。",
    seek: 0.5,
    highlight: "U（正交新轴）与 Λ（主方向方差）",
    state: {
      stepId: "role-U-Lambda",
      progress: 0.5,
      highlight: "U（正交新轴）与 Λ（主方向方差）",
      selectedObject: "U",
      params: { preset: "rotated", selectedRole: "U", Lambda: "diag(9, 1)", U: "45°正交旋转矩阵" },
      observation: "X → Σ → U 找到正交新坐标轴 U，同时得到各主方向方差 Λ = diag(9,1)。",
    },
    takeaway: "U 提供正交新坐标轴，Λ 记录每个主方向上的方差大小。",
  },
  {
    id: "role-Z",
    title: "XU = Z：用尺子量原数据",
    narration: "看下面第二条路线：XU 等于 Z。拿着刚才找到的正交尺子 U 重新量原数据 X，得到的新坐标就是 Z。因为 U 是正交阵，每个点只换了读数，不会被拉长。",
    seek: 0.75,
    highlight: "Z = XU（新坐标下的数据）",
    state: {
      stepId: "role-Z",
      progress: 0.75,
      highlight: "Z = XU（新坐标下的数据）",
      selectedObject: "Z",
      params: { preset: "rotated", selectedRole: "Z", inputPoint: "(3, 1)", outputPoint: "(2.83, -1.41)" },
      observation: "Z = XU 把 (3,1) 旋成 (2.83, -1.41)，到原点距离平方仍为 10。",
    },
    takeaway: "换基投影用的是 Z = XU，只旋转坐标读数而不拉伸点云。",
  },
  {
    id: "transfer-check",
    title: "检验：原轴即主轴",
    narration: "做一个检验：如果 Σ 已经是 diag(9, 1)，说明原坐标轴恰好就是主方向，所以 U 是单位矩阵 I。那点 (3, 1) 换完坐标后依然是 (3, 1)，绝不会变成 (27, 1)！",
    seek: 1,
    highlight: "检验：Σ=diag(9,1), U=I ⇒ (3,1) 仍是 (3,1)",
    state: {
      stepId: "transfer-check",
      progress: 1,
      highlight: "检验：Σ=diag(9,1), U=I ⇒ (3,1) 仍是 (3,1)",
      selectedObject: "U",
      params: { preset: "aligned", selectedRole: "U", Sigma: "[[9,0],[0,1]]", U: "I", inputPoint: "(3, 1)", outputPoint: "(3, 1)", wrongSigmaPoint: "(27, 1)" },
      observation: "当 Σ=diag(9,1)、U=I 时，xU = (3,1) 保持不变；若误乘 Σ 会错成 (27,1)。",
    },
    takeaway: "原轴已是主方向时 U=I，点 (3,1) 仍是 (3,1)，这验证了 Σ 与 U 的角色彻底分开。",
  },
];

const CODE = `
function mount({ root, data, viewport, initialState, reportState }) {
  const model = Array.isArray(data) && data[0] && data[0].value ? data[0].value : data;
  const roles = model.roles;
  const presets = model.presets;

  root.innerHTML = \`
    <style>
      .pca {
        box-sizing: border-box; padding: 16px; width: 100%; height: 100%;
        display: flex; flex-direction: column; gap: 8px;
        background: var(--viz-bg); color: var(--viz-fg);
        font: 14px/1.35 system-ui, sans-serif;
      }
      .pca-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
      .pca-bar { display: flex; flex-wrap: wrap; gap: 6px; }
      .pca-btn {
        min-height: 44px; padding: 0 10px; border-radius: 6px;
        border: 1px solid var(--viz-line); background: var(--viz-bg); color: var(--viz-fg);
        cursor: pointer; font: 14px/1 system-ui, sans-serif;
      }
      .pca-btn[aria-pressed="true"] {
        border-color: var(--viz-accent); color: var(--viz-accent); font-weight: 600;
      }
      .pca-stage { flex: 1; min-height: 112px; }
      .pca-stage svg { display: block; width: 100%; height: 100%; }
      .pca-foot {
        margin: 0; font-size: 14px; color: var(--viz-muted);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
    </style>
    <div class="pca">
      <div class="pca-top">
        <div class="pca-bar" role="group" aria-label="选择 PCA 对象"></div>
        <button id="pca-preset" type="button" class="pca-btn" data-viz-object="preset"></button>
      </div>
      <div class="pca-stage"><svg role="img" aria-label="PCA 五个对象与两条核心路线关系图"></svg></div>
      <p class="pca-foot"></p>
    </div>\`;

  const bar = root.querySelector(".pca-bar");
  const presetBtn = root.querySelector("#pca-preset");
  const svg = root.querySelector("svg");
  const foot = root.querySelector(".pca-foot");
  const NS = "http://www.w3.org/2000/svg";

  const roleButtons = roles.map((r) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pca-btn";
    btn.id = "role-btn-" + r.id;
    btn.textContent = r.symbol;
    btn.setAttribute("aria-label", r.symbol + " " + r.what);
    btn.setAttribute("data-viz-object", r.id);
    bar.append(btn);
    return { role: r, btn };
  });

  let selectedRole = "X";
  let preset = "rotated";
  let stepId = "role-X";
  let highlight = "X（中心化原始数据）";
  let view = viewport;

  function el(tag, attrs, text) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function currentState() {
    const r = roles.find((item) => item.id === selectedRole) || roles[0];
    const p = presets[preset];
    const idx = roles.findIndex((item) => item.id === selectedRole);
    return {
      stepId,
      progress: preset === "aligned" ? 1 : Number((Math.max(0, idx) / Math.max(1, roles.length)).toFixed(2)),
      highlight,
      selectedObject: selectedRole,
      params: {
        preset,
        selectedRole,
        Sigma: p.Sigma,
        U: p.U,
        inputPoint: p.inputPoint,
        outputPoint: p.outputPoint,
        wrongSigmaPoint: p.wrongSigmaPoint,
      },
      observation: r.symbol + "（" + r.what + "）：" + r.job + "。当前 " + p.inputPoint + "·U=" + p.outputPoint + "（误乘Σ得" + p.wrongSigmaPoint + "）。",
    };
  }

  function drawNode(x, y, bw, bh, id, title, sub) {
    const active = selectedRole === id;
    svg.append(
      el("rect", {
        x, y, width: bw, height: bh, rx: 8,
        fill: active ? "color-mix(in srgb, var(--viz-accent) 16%, var(--viz-bg))" : "var(--viz-bg)",
        stroke: active ? "var(--viz-accent)" : "var(--viz-line)",
        "stroke-width": active ? 2.5 : 1.4,
        "data-viz-overlap": "allow",
      }),
      el("text", {
        x: x + bw / 2, y: y + bh * 0.44, "text-anchor": "middle",
        fill: active ? "var(--viz-accent)" : "var(--viz-fg)", "font-size": 15, "font-weight": 700,
      }, title),
      el("text", {
        x: x + bw / 2, y: y + bh * 0.8, "text-anchor": "middle",
        fill: "var(--viz-muted)", "font-size": 14,
      }, sub),
    );
  }

  function render() {
    roleButtons.forEach(({ role, btn }) => btn.setAttribute("aria-pressed", String(role.id === selectedRole)));
    const p = presets[preset];
    presetBtn.textContent = preset === "aligned" ? "U=I 检验" : "斜向示例";
    presetBtn.setAttribute("aria-pressed", String(preset === "aligned"));

    const w = Math.max(280, Math.round(svg.clientWidth || (view.width - 32)));
    const h = Math.max(112, Math.round(svg.clientHeight || (view.height - 110)));
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.replaceChildren();

    // Simultaneous 2-row architecture:
    // Row 1 (找尺子): X -> Σ -> U  (+ Λ)
    // Row 2 (量数据): X × U = Z
    const colGap = 14;
    const bw = Math.max(58, Math.floor((w - colGap * 3 - 8) / 4));
    const bh = Math.max(40, Math.min(48, Math.floor((h - 24) / 2)));
    const y1 = 4;
    const y2 = y1 + bh + 16;
    const xs = [4, 4 + bw + colGap, 4 + (bw + colGap) * 2, 4 + (bw + colGap) * 3];

    // Row 1 arrows
    const mid1 = y1 + bh / 2;
    svg.append(
      el("line", { x1: xs[0] + bw, y1: mid1, x2: xs[1], y2: mid1, stroke: "var(--viz-accent)", "stroke-width": 2, "data-viz-overlap": "allow" }),
      el("line", { x1: xs[1] + bw, y1: mid1, x2: xs[2], y2: mid1, stroke: "var(--viz-accent)", "stroke-width": 2, "data-viz-overlap": "allow" }),
      el("line", { x1: xs[2] + bw, y1: mid1, x2: xs[3], y2: mid1, stroke: "var(--viz-muted)", "stroke-width": 1.6, "stroke-dasharray": "4 3", "data-viz-overlap": "allow" }),
    );
    drawNode(xs[0], y1, bw, bh, "X", "X", "原数据");
    drawNode(xs[1], y1, bw, bh, "Sigma", "Σ", "协方差");
    drawNode(xs[2], y1, bw, bh, "U", "U", "新正交轴");
    drawNode(xs[3], y1, bw, bh, "Lambda", "Λ", "主方差");

    // Row 2: X * U = Z
    const mid2 = y2 + bh / 2;
    svg.append(
      el("text", { x: xs[0] + bw + colGap / 2, y: mid2 + 5, "text-anchor": "middle", fill: "var(--viz-fg)", "font-size": 15, "font-weight": 600 }, "×"),
      el("text", { x: xs[1] + bw + colGap / 2, y: mid2 + 5, "text-anchor": "middle", fill: "var(--viz-accent)", "font-size": 15, "font-weight": 700 }, "="),
    );
    drawNode(xs[0], y2, bw, bh, "X", "X", "原数据");
    drawNode(xs[1], y2, bw, bh, "U", "U", "新尺子");
    drawNode(xs[2], y2, bw, bh, "Z", "Z", "新坐标");

    // Numeric check on bottom-right slot
    svg.append(
      el("text", { x: xs[3], y: y2 + 16, fill: "var(--viz-accent)", "font-size": 14, "font-weight": 600 }, "xU=" + p.outputPoint),
      el("text", { x: xs[3], y: y2 + 36, fill: "var(--viz-muted)", "font-size": 14 }, "xΣ≠" + p.wrongSigmaPoint),
    );

    const activeRole = roles.find((item) => item.id === selectedRole) || roles[0];
    foot.textContent = activeRole.symbol + "：" + activeRole.job + "（示例）";
  }

  function applyState(state) {
    if (!state) return;
    if (state.params && (state.params.preset === "rotated" || state.params.preset === "aligned")) {
      preset = state.params.preset;
    }
    if (state.params && typeof state.params.selectedRole === "string" && roles.some((r) => r.id === state.params.selectedRole)) {
      selectedRole = state.params.selectedRole;
    } else if (typeof state.selectedObject === "string" && roles.some((r) => r.id === state.selectedObject)) {
      selectedRole = state.selectedObject;
    }
    if (typeof state.stepId === "string") stepId = state.stepId;
    if (typeof state.highlight === "string") highlight = state.highlight;
    render();
  }

  const cleanups = roleButtons.map(({ role, btn }) => {
    const onClick = () => {
      selectedRole = role.id;
      highlight = role.symbol + "（" + role.what + "）";
      stepId = role.id === "Lambda" ? "role-U-Lambda" : "role-" + role.id;
      render();
      reportState(currentState(), "user");
    };
    btn.addEventListener("click", onClick);
    return () => btn.removeEventListener("click", onClick);
  });

  const onPreset = () => {
    preset = preset === "rotated" ? "aligned" : "rotated";
    if (preset === "aligned") {
      stepId = "transfer-check";
      selectedRole = "U";
      highlight = "检验：Σ=diag(9,1), U=I ⇒ (3,1) 仍是 (3,1)";
    } else {
      stepId = "role-Z";
    }
    render();
    reportState(currentState(), "user");
  };
  presetBtn.addEventListener("click", onPreset);

  if (initialState) applyState(initialState);
  else render();
  reportState(currentState(), "program");

  return {
    seek(t) {
      const p = Math.min(1, Math.max(0, t));
      if (p < 0.2) { preset = "rotated"; selectedRole = "X"; stepId = "role-X"; }
      else if (p < 0.45) { preset = "rotated"; selectedRole = "Sigma"; stepId = "role-Sigma"; }
      else if (p < 0.65) { preset = "rotated"; selectedRole = "U"; stepId = "role-U-Lambda"; }
      else if (p < 0.9) { preset = "rotated"; selectedRole = "Z"; stepId = "role-Z"; }
      else { preset = "aligned"; selectedRole = "U"; stepId = "transfer-check"; }
      render();
      reportState(currentState(), "program");
    },
    setState(next) { applyState(next); reportState(currentState(), "program"); },
    getState: currentState,
    resize(next) { view = next; render(); },
    dispose() {
      cleanups.forEach((fn) => fn());
      presetBtn.removeEventListener("click", onPreset);
      root.replaceChildren();
    },
  };
}
`.trim();

export const PCA_ROLES_INTERACTIVE_SPEC: VisualSpec = {
  code: CODE,
  libraries: [],
  caption: "PCA 五个对象的职责分工：X → Σ → U 与 XU = Z（示例）",
  summary: "同屏展示 X, Σ, U, Λ, Z 的分工：第一条路线从 X 算出 Σ 再求正交轴 U（附方差 Λ），第二条路线只用 U 计算新坐标 Z = XU。",
  data: PCA_ROLES_DATA,
};

export const PCA_ROLES_GUIDED_SPEC: VisualSpec = {
  ...PCA_ROLES_INTERACTIVE_SPEC,
  steps: PCA_ROLES_STEPS,
};

export const PCA_ROLES_IMPROVED_TEXT = [
  "### PCA 五个对象的角色表：$X, \\Sigma, U, \\Lambda, Z$",
  "",
  "| 对象 | 它是什么 | 它负责什么 |",
  "|---|---|---|",
  "| $X$ | 中心化后的原始数据 | 被分析、被投影，本身位置不动 |",
  "| $\\Sigma$ | 数据的协方差矩阵 | 描述各方向分散程度，**只用来找轴，不拿来换坐标** |",
  "| $U$ | 从 $\\Sigma$ 求出的正交特征向量 | 提供新坐标轴（新尺子） |",
  "| $\\Lambda$ | 对应的特征值 | 描述各主方向的方差大小 |",
  "| $Z$ | 新坐标下的数据 | 作为换基后的结果 |",
  "",
  "记住两条独立路线：",
  "1. **先从数据里找尺子**：$X \\longrightarrow \\Sigma \\longrightarrow U$（顺带得到方差 $\\Lambda$）。",
  "2. **再用找到的尺子量原数据**：$X U = Z$。",
  "",
  "**检验是否分清 $\\Sigma$ 与 $U$**：若 $\\Sigma = \\begin{pmatrix}9&0\\\\0&1\\end{pmatrix}$、$U = I$，点 $(3,1)$ 换完坐标后依然是 **$(3,1)$**（算 $xU$），而不是被 $\\Sigma$ 拉成 $(27,1)$。",
].join("\n");
