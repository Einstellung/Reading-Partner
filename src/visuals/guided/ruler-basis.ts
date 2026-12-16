import type { VisualGuidedStep, VisualSpec } from "../contract";

export const RULER_BASIS_DATA = {
  ruler: {
    oldUnitMeters: 1,
    newUnitMeters: 2,
    stretchFactor: 3,
    stickMetersBefore: 2,
  },
  general2d: {
    T: [[3, 0], [0, 1]],
    A: [[1, 1], [0, 1]],
    Ainv: [[1, -1], [0, 1]],
    TA: [[3, 2], [0, 1]],
    vNew: [0, 1],
  },
  commute2d: {
    T: [[3, 0], [0, 3]],
    A: [[1, 1], [0, 1]],
    Ainv: [[1, -1], [0, 1]],
    TA: [[3, 0], [0, 3]],
    vNew: [0, 1],
  },
};

export const RULER_BASIS_STEPS: VisualGuidedStep[] = [
  {
    id: "ruler-commonsense",
    title: "1D 双尺子常识",
    narration: "先看一维木棍。2 米的木棍拉长 3 倍变成 6 米。换一把 1 格等于 2 米的新尺子，拉前读 1 格，拉后必须读 3 格，仍是 3 倍。",
    seek: 0,
    highlight: "物理木棍（2米 → 6米）",
    state: {
      stepId: "ruler-commonsense",
      progress: 0,
      highlight: "物理木棍（2米 → 6米）",
      selectedObject: "stick",
      params: { mode: "1d-ruler", phase: "compare", A: 2, T: 3, TA: 3, wrongAinvT: 1.5, commutes: true },
      observation: "同一根木棍拉长 3 倍，换 2 米一格的新尺子后仍从 1 格变成 3 格。",
    },
    takeaway: "物理动作本身不变，新尺子下的结果必须是 3 格，而不是 1.5 格。",
  },
  {
    id: "ruler-three-hops",
    title: "两端换算 A⁻¹TA",
    narration: "你手里只有新尺子读数 1 格。旧规则 T 吃的是米，所以先乘 A 变回 2 米，拉长 3 倍到 6 米，再乘 A 逆变回 3 格。只乘 A 逆 T 会得出矛盾的 1.5 格。",
    seek: 0.25,
    highlight: "三步路径 1格 → 2米 → 6米 → 3格",
    state: {
      stepId: "ruler-three-hops",
      progress: 0.25,
      highlight: "三步路径 1格 → 2米 → 6米 → 3格",
      selectedObject: "pipeline",
      params: { mode: "1d-ruler", phase: "pipeline", A: 2, T: 3, TA: 3, wrongAinvT: 1.5, commutes: true },
      observation: "1格 —(×A)→ 2米 —(×T)→ 6米 —(×A⁻¹)→ 3格；漏掉右边的 A 会算出错误的 1.5 格。",
    },
    takeaway: "右边乘 A 负责把输入翻译回旧坐标，左边乘 A⁻¹ 负责把输出翻译回新坐标。",
  },
  {
    id: "2d-basis-action",
    title: "2D 斜基换基",
    narration: "升到二维，看横向拉长 3 倍、纵向不变的 T，配上一组斜基 A。同一个点先用 A 翻译回旧坐标，做拉伸，再用 A 逆读回新坐标，得到的新矩阵 T_A 变成了 [[3,2],[0,1]]，不再等于 T。",
    seek: 0.6,
    highlight: "T_A = [[3,2],[0,1]] ≠ T",
    state: {
      stepId: "2d-basis-action",
      progress: 0.6,
      highlight: "T_A = [[3,2],[0,1]] ≠ T",
      selectedObject: "2d-general",
      params: { mode: "2d-general", T: "[[3,0],[0,1]]", A: "[[1,1],[0,1]]", TA: "[[3,2],[0,1]]", commutes: false },
      observation: "二维斜基下 AT ≠ TA，同一拉伸动作的新坐标矩阵变为 [[3,2],[0,1]] ≠ T。",
    },
    takeaway: "不同方向伸缩比例不同时，AT ≠ TA，换基后的矩阵通常会改变。",
  },
  {
    id: "2d-commute-boundary",
    title: "显式边界 AT = TA",
    narration: "注意一维类比的边界：并不是高维永远抵消不了！只要把 T 换成各方向等比拉长 3 倍的 3I，这时 AT 等于 TA，即使在二维斜基下，T_A 依然抵消回 3I。",
    seek: 1,
    highlight: "边界条件 AT = TA",
    state: {
      stepId: "2d-commute-boundary",
      progress: 1,
      highlight: "边界条件 AT = TA",
      selectedObject: "2d-commute",
      params: { mode: "2d-commute", T: "[[3,0],[0,3]]", A: "[[1,1],[0,1]]", TA: "[[3,0],[0,3]]", commutes: true },
      observation: "当 T = 3I 时满足 AT = TA，因此即使在二维斜基下也有 A⁻¹TA = T = 3I。",
    },
    takeaway: "严格边界是 A⁻¹TA = T ⟺ AT = TA；只有不满足可交换时，矩阵才会变。",
  },
];

const CODE = `
function mount({ root, data, viewport, initialState, reportState }) {
  const model = Array.isArray(data) && data[0] && data[0].value ? data[0].value : data;
  const MODES = [
    { id: "1d-ruler", label: "1D 双尺子" },
    { id: "2d-general", label: "2D 斜基 (AT≠TA)" },
    { id: "2d-commute", label: "2D 边界 (AT=TA)" },
  ];

  root.innerHTML = \`
    <style>
      .rb {
        box-sizing: border-box; padding: 16px; width: 100%; height: 100%;
        display: flex; flex-direction: column; gap: 8px;
        background: var(--viz-bg); color: var(--viz-fg);
        font: 14px/1.35 system-ui, sans-serif;
      }
      .rb-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
      .rb-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
      .rb-btn {
        min-height: 44px; padding: 0 10px; border-radius: 6px;
        border: 1px solid var(--viz-line); background: var(--viz-bg); color: var(--viz-fg);
        cursor: pointer; font: 14px/1 system-ui, sans-serif;
      }
      .rb-btn[aria-pressed="true"] {
        border-color: var(--viz-accent); color: var(--viz-accent); font-weight: 600;
      }
      .rb-stage { flex: 1; min-height: 110px; position: relative; }
      .rb-stage svg { display: block; width: 100%; height: 100%; }
      .rb-note {
        margin: 0; font-size: 14px; color: var(--viz-muted);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
    </style>
    <div class="rb">
      <div class="rb-top">
        <div class="rb-tabs" role="group" aria-label="切换对照模式"></div>
      </div>
      <div class="rb-stage"><svg role="img" aria-label="一维双尺子到二维换基对照图"></svg></div>
      <p class="rb-note"></p>
    </div>\`;

  const tabs = root.querySelector(".rb-tabs");
  const svg = root.querySelector("svg");
  const note = root.querySelector(".rb-note");
  const NS = "http://www.w3.org/2000/svg";

  const buttons = MODES.map((m) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rb-btn";
    btn.id = "mode-" + m.id;
    btn.textContent = m.label;
    btn.setAttribute("data-viz-object", m.id);
    tabs.append(btn);
    return { id: m.id, btn };
  });

  let mode = "1d-ruler";
  let highlight = "物理木棍（2米 → 6米）";
  let phase = "compare";
  let view = viewport;

  function el(tag, attrs, text) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function currentState() {
    if (mode === "1d-ruler") {
      return {
        stepId: phase === "pipeline" ? "ruler-three-hops" : "ruler-commonsense",
        progress: phase === "pipeline" ? 0.25 : 0,
        highlight,
        selectedObject: phase === "pipeline" ? "pipeline" : "stick",
        params: { mode, phase, A: model.ruler.newUnitMeters, T: model.ruler.stretchFactor, TA: model.ruler.stretchFactor, wrongAinvT: 1.5, commutes: true },
        observation: phase === "pipeline"
          ? "1格 —(×A)→ 2米 —(×T)→ 6米 —(×A⁻¹)→ 3格；漏掉右边的 A 会算出错误的 1.5 格。"
          : "同一根木棍拉长 3 倍，换 2 米一格的新尺子后仍从 1 格变成 3 格。",
      };
    }
    if (mode === "2d-general") {
      return {
        stepId: "2d-basis-action",
        progress: 0.6,
        highlight,
        selectedObject: "2d-general",
        params: { mode, T: "[[3,0],[0,1]]", A: "[[1,1],[0,1]]", TA: "[[3,2],[0,1]]", commutes: false },
        observation: "二维斜基下 AT ≠ TA，同一拉伸动作的新坐标矩阵变为 [[3,2],[0,1]] ≠ T。",
      };
    }
    return {
      stepId: "2d-commute-boundary",
      progress: 1,
      highlight,
      selectedObject: "2d-commute",
      params: { mode, T: "[[3,0],[0,3]]", A: "[[1,1],[0,1]]", TA: "[[3,0],[0,3]]", commutes: true },
      observation: "当 T = 3I 时满足 AT = TA，因此即使在二维斜基下也有 A⁻¹TA = T = 3I。",
    };
  }

  function render1D(w, h) {
    const padX = 16;
    const usableW = Math.max(220, w - padX * 2);
    const barW = usableW - 16;
    const unitPx = barW / 7;
    const y1 = Math.max(30, h * 0.24);
    const y2 = Math.max(y1 + 42, h * 0.56);
    const yPipe = Math.min(h - 14, Math.max(y2 + 34, h * 0.86));

    // Old ruler: 1 grid = 1m
    svg.append(
      el("line", { x1: padX, y1, x2: padX + unitPx * 6.4, y2: y1, stroke: "var(--viz-line)", "stroke-width": 2, "data-viz-overlap": "allow" }),
      el("rect", { x: padX, y: y1 - 8, width: unitPx * 2, height: 16, rx: 3, fill: "var(--viz-muted)", opacity: 0.35, "data-viz-overlap": "allow" }),
      el("rect", { x: padX, y: y1 - 5, width: unitPx * 6, height: 10, rx: 3, fill: "var(--viz-accent)", opacity: 0.8, "data-viz-overlap": "allow" }),
      el("text", { x: padX, y: y1 - 12, fill: "var(--viz-fg)", "font-size": 14 }, "旧尺(1格=1米): 2米 → 6米 (×3)"),
    );

    // New ruler: 1 grid = 2m
    svg.append(
      el("line", { x1: padX, y1: y2, x2: padX + unitPx * 6.4, y2: y2, stroke: "var(--viz-line)", "stroke-width": 2, "data-viz-overlap": "allow" }),
      el("rect", { x: padX, y: y2 - 8, width: unitPx * 2, height: 16, rx: 3, fill: "var(--viz-muted)", opacity: 0.35, "data-viz-overlap": "allow" }),
      el("rect", { x: padX, y: y2 - 5, width: unitPx * 6, height: 10, rx: 3, fill: "var(--viz-accent)", opacity: 0.8, "data-viz-overlap": "allow" }),
      el("text", { x: padX, y: y2 - 12, fill: "var(--viz-fg)", "font-size": 14 }, "新尺(1格=2米): 1格 → 3格 (×3)"),
    );

    const pipeText = phase === "pipeline"
      ? "1格 —A→ 2米 —T→ 6米 —A⁻¹→ 3格  |  错用 A⁻¹T 得 1.5 格"
      : "T_A = A⁻¹TA = 3  |  错用 A⁻¹T = 1.5（违背常识）";
    svg.append(
      el("text", { x: padX, y: yPipe, fill: "var(--viz-accent)", "font-size": 14, "font-weight": 600 }, pipeText),
    );
    note.textContent = "示例 · 不变量：物理木棍长度 2米→6米 不变";
  }

  function render2D(w, h, commute) {
    const cfg = commute ? model.commute2d : model.general2d;
    const plotW = Math.min(w * 0.46, 220);
    const ox = 24;
    const oy = h - 22;
    const scale = Math.min((plotW - 30) / 4.2, (h - 40) / 3.4);
    const pt = (x, y) => [ox + x * scale, oy - y * scale];

    // Axes + oblique basis A = [[1,1],[0,1]]
    const [x0, y0] = pt(0, 0);
    const [ex, ey] = pt(3.8, 0);
    const [fx, fy] = pt(0, 3.2);
    const [ax, ay] = pt(1, 1);
    const [vx, vy] = pt(1, 1);
    const [tvx, tvy] = commute ? pt(3, 3) : pt(3, 1);

    svg.append(
      el("line", { x1: x0, y1: y0, x2: ex, y2: ey, stroke: "var(--viz-line)", "stroke-width": 1.5, "data-viz-overlap": "allow" }),
      el("line", { x1: x0, y1: y0, x2: fx, y2: fy, stroke: "var(--viz-line)", "stroke-width": 1.5, "data-viz-overlap": "allow" }),
      el("line", { x1: x0, y1: y0, x2: ax, y2: ay, stroke: "var(--viz-muted)", "stroke-width": 2, "stroke-dasharray": "4 3", "data-viz-overlap": "allow" }),
      el("line", { x1: x0, y1: y0, x2: vx, y2: vy, stroke: "var(--viz-muted)", "stroke-width": 2.5, "data-viz-overlap": "allow" }),
      el("line", { x1: x0, y1: y0, x2: tvx, y2: tvy, stroke: "var(--viz-accent)", "stroke-width": 3, "data-viz-overlap": "allow" }),
      el("circle", { cx: tvx, cy: tvy, r: 4, fill: "var(--viz-accent)", "data-viz-overlap": "allow" }),
    );

    const tx = Math.max(plotW + 14, w * 0.48);
    const lines = commute
      ? [
          "T = 3I（各向同性 ×3）",
          "斜基 A = [[1,1],[0,1]]",
          "AT = TA  ⇒  T_A = 3I",
          "v_A=(0,1) → v'_A=(0,3)",
        ]
      : [
          "T = diag(3,1)（仅横拉 ×3）",
          "斜基 A = [[1,1],[0,1]]",
          "AT ≠ TA  ⇒  T_A = [[3,2],[0,1]]",
          "v_A=(0,1) → v'_A=(2,1)",
        ];
    const gap = Math.max(22, Math.min(30, (h - 24) / lines.length));
    lines.forEach((text, i) => {
      svg.append(el("text", {
        x: tx,
        y: 22 + i * gap,
        fill: i === 2 ? "var(--viz-accent)" : "var(--viz-fg)",
        "font-size": 14,
        "font-weight": i === 2 ? 600 : 400,
      }, text));
    });
    note.textContent = commute
      ? "边界：A⁻¹TA = T ⟺ AT = TA（T=3I 可交换，矩阵不变）"
      : "示例：物理箭头 v→Tv 不变，斜基下矩阵变为 T_A = [[3,2],[0,1]]";
  }

  function render() {
    buttons.forEach(({ id, btn }) => btn.setAttribute("aria-pressed", String(id === mode)));
    const w = Math.max(280, Math.round(svg.clientWidth || (view.width - 32)));
    const h = Math.max(110, Math.round(svg.clientHeight || (view.height - 110)));
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.replaceChildren();
    if (mode === "1d-ruler") render1D(w, h);
    else render2D(w, h, mode === "2d-commute");
  }

  function applyState(state) {
    if (!state) return;
    if (state.params && typeof state.params.mode === "string") {
      if (MODES.some((m) => m.id === state.params.mode)) mode = state.params.mode;
    }
    if (state.params && typeof state.params.phase === "string") {
      phase = state.params.phase;
    } else if (state.stepId === "ruler-three-hops") {
      mode = "1d-ruler";
      phase = "pipeline";
    } else if (state.stepId === "ruler-commonsense") {
      mode = "1d-ruler";
      phase = "compare";
    } else if (state.stepId === "2d-basis-action") {
      mode = "2d-general";
    } else if (state.stepId === "2d-commute-boundary") {
      mode = "2d-commute";
    }
    if (typeof state.highlight === "string") highlight = state.highlight;
    render();
  }

  function seek(t) {
    const p = Math.min(1, Math.max(0, t));
    if (p < 0.2) { mode = "1d-ruler"; phase = "compare"; highlight = "物理木棍（2米 → 6米）"; }
    else if (p < 0.45) { mode = "1d-ruler"; phase = "pipeline"; highlight = "三步路径 1格 → 2米 → 6米 → 3格"; }
    else if (p < 0.8) { mode = "2d-general"; highlight = "T_A = [[3,2],[0,1]] ≠ T"; }
    else { mode = "2d-commute"; highlight = "边界条件 AT = TA"; }
    render();
    reportState(currentState(), "program");
  }

  const handlers = buttons.map(({ id, btn }) => {
    const onClick = () => {
      mode = id;
      phase = id === "1d-ruler" ? "pipeline" : "compare";
      highlight = id === "1d-ruler" ? "三步路径 1格 → 2米 → 6米 → 3格"
        : id === "2d-general" ? "T_A = [[3,2],[0,1]] ≠ T"
        : "边界条件 AT = TA";
      render();
      reportState(currentState(), "user");
    };
    btn.addEventListener("click", onClick);
    return { btn, onClick };
  });

  if (initialState) applyState(initialState);
  else render();
  reportState(currentState(), "program");

  return {
    seek,
    setState(next) { applyState(next); reportState(currentState(), "program"); },
    getState: currentState,
    resize(next) { view = next; render(); },
    dispose() {
      handlers.forEach(({ btn, onClick }) => btn.removeEventListener("click", onClick));
      root.replaceChildren();
    },
  };
}
`.trim();

export const RULER_BASIS_INTERACTIVE_SPEC: VisualSpec = {
  code: CODE,
  libraries: [],
  caption: "1D 尺子 → 2D 换基：T_A = A⁻¹TA 与边界条件 AT = TA（示例）",
  summary: "先用 1D 双尺子常识检验输入输出两端换算，再切到 2D 斜基对比 AT ≠ TA 与边界 AT = TA。",
  data: RULER_BASIS_DATA,
};

export const RULER_BASIS_GUIDED_SPEC: VisualSpec = {
  ...RULER_BASIS_INTERACTIVE_SPEC,
  steps: RULER_BASIS_STEPS,
};

export const RULER_BASIS_IMPROVED_TEXT = [
  "### 1D 尺子 → 2D 换基：$T_A = A^{-1} T A$",
  "",
  "先用常识锁定答案：一根 **2 米** 的木棍拉长 **3 倍** 变成 **6 米**。换成 **1 格 = 2 米** 的新尺子，拉伸前读作 **1 格**，拉伸后必须读作 **3 格**（依然是 3 倍）。",
  "",
  "| 尺子 | 拉伸前 | 同一个物理动作 | 拉伸后 |",
  "|---|---:|:---:|---:|",
  "| 旧尺子（1 格 = 1 米） | 2 米 | ×3 → | 6 米 |",
  "| 新尺子（1 格 = 2 米） | 1 格 | ×3 → | 3 格 |",
  "",
  "你手里只有新尺子的读数 1 格，旧规则 $T$ 接收的是米，所以必须三步走：",
  "$$1\\text{ 格} \\xrightarrow{A} 2\\text{ 米} \\xrightarrow{T} 6\\text{ 米} \\xrightarrow{A^{-1}} 3\\text{ 格}$$",
  "如果漏掉右边的 $A$（只算 $A^{-1}T$），会得到违背常识的 **1.5 格**。",
  "",
  "**升到二维与严格边界**：在二维斜基 $A = \\begin{pmatrix}1&1\\\\0&1\\end{pmatrix}$ 下，横向拉伸 $T = \\begin{pmatrix}3&0\\\\0&1\\end{pmatrix}$ 变成 $T_A = A^{-1}TA = \\begin{pmatrix}3&2\\\\0&1\\end{pmatrix} \\neq T$。但高维并不是永远抵消不了——严格条件是 $A^{-1}TA = T \\iff AT = TA$（例如各向同性拉伸 $T=3I$，换基后仍为 $3I$）。",
].join("\n");
