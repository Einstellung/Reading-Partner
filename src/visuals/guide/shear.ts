import type { VisualSpec } from "../contract";

export const shear: VisualSpec = {
  libraries: ["d3"],
  caption: "线性剪切｜《The Little Book of Generative AI Foundations》第 17–18 页，图 1.1",
  summary: "沿滑块从单位矩阵走到剪切矩阵。浅色网格保留原坐标，第一基向量不动，第二基向量与整张网格由同一个矩阵变换。",
  // Figure 1.1, section 1.1.1. The public v2 PDF uses pages 11–12.
  data: { start: [[1, 0], [0, 1]], end: [[1, 1], [0, 1]] },
  code: `
function mount({ root, data, libs, viewport }) {
  const { d3 } = libs;
  root.innerHTML = \`
    <style>
      .shear {
        box-sizing: border-box; padding: 16px; display: grid; gap: 8px;
        background: var(--viz-bg); color: var(--viz-fg); font: 14px/20px system-ui, sans-serif;
      }
      .shear svg { display: block; }
      .shear text { fill: var(--viz-fg); }
      .shear-reference { display: flex; align-items: center; gap: 8px; color: var(--viz-muted); }
      .shear-reference::before { content: ""; width: 16px; border-top: 2px dashed var(--viz-line); }
      .shear-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .shear-controls input { margin: 0; flex: 1; min-width: 80px; height: 44px; accent-color: var(--viz-accent); }
      .shear-controls input:focus-visible { outline: 2px solid var(--viz-accent); outline-offset: -2px; }
      .shear-matrix { justify-self: center; font: 14px/20px ui-monospace, monospace; }
    </style>
    <div class="shear">
      <span class="shear-reference">Original grid</span>
      <svg role="img" aria-label="Original and sheared grids with basis vectors"></svg>
      <output class="shear-matrix" for="shear-progress"></output>
      <div class="shear-controls">
        <label for="shear-progress">Shear</label>
        <input id="shear-progress" type="range" min="0" max="1" step="any" value="0">
      </div>
    </div>\`;
  const plot = d3.select(root.querySelector("svg"));
  const input = root.querySelector("input");
  const readout = root.querySelector("output");
  const extent = 2;
  const ticks = d3.range(-extent, extent + 1);
  const grid = [
    ...ticks.map(x => [[x, -extent], [x, extent]]),
    ...ticks.map(y => [[-extent, y], [extent, y]]),
  ];
  const basis = [[1, 0], [0, 1]];
  function apply(matrix, [x, y]) {
    return matrix.map(([a, b]) => a * x + b * y);
  }
  const corners = grid.flat();
  const endpoints = [corners, ...[data.start, data.end].map(matrix => corners.map(point => apply(matrix, point)))].flat();
  const xExtent = d3.max(endpoints, point => Math.abs(point[0]));
  const yExtent = d3.max(endpoints, point => Math.abs(point[1]));
  const original = plot.append("g")
    .attr("stroke", "var(--viz-line)").attr("stroke-dasharray", "3 3")
    .selectAll("line").data(grid).join("line").attr("data-viz-overlap", "allow");
  const sheared = plot.append("g").attr("stroke", "var(--viz-accent)").attr("stroke-opacity", 0.55)
    .selectAll("line").data(grid).join("line").attr("data-viz-overlap", "allow");
  const arrows = plot.append("g").attr("fill", "none").attr("stroke-width", 2)
    .selectAll("path").data(basis).join("path").attr("data-viz-overlap", "allow")
    .attr("stroke", (_, index) => index === 0 ? "var(--viz-fg)" : "var(--viz-accent)");
  const labels = plot.selectAll("text").data(["Ae₁", "Ae₂"]).join("text").text(label => label);
  let progress = 0;
  let view = viewport;

  function render() {
    const matrix = data.start.map((row, i) =>
      row.map((value, j) => d3.interpolateNumber(value, data.end[i][j])(progress)));
    const width = view.width - 32;
    const height = view.height - 140;
    const scale = Math.min((width - 16) / (xExtent * 2), (height - 12) / (yExtent * 2));
    const project = ([x, y]) => [width / 2 + x * scale, height / 2 - y * scale];
    plot.attr("width", width).attr("height", height).attr("viewBox", [0, 0, width, height].join(" "));

    function drawGrid(lines, transform) {
      lines.each(function ([from, to]) {
        const [x1, y1] = project(transform(from));
        const [x2, y2] = project(transform(to));
        d3.select(this).attr("x1", x1).attr("y1", y1).attr("x2", x2).attr("y2", y2);
      });
    }
    drawGrid(original, point => point);
    drawGrid(sheared, point => apply(matrix, point));

    const [originX, originY] = project([0, 0]);
    const tips = basis.map(point => project(apply(matrix, point)));
    arrows.attr("d", (_, index) => {
      const [x, y] = tips[index];
      const angle = Math.atan2(y - originY, x - originX);
      function wing(direction) {
        const offset = angle + direction * Math.PI / 6;
        return [x - 7 * Math.cos(offset), y - 7 * Math.sin(offset)].join(" ");
      }
      return "M " + originX + " " + originY + " L " + x + " " + y
        + " M " + wing(-1) + " L " + x + " " + y + " L " + wing(1);
    });
    labels.attr("x", (_, index) => tips[index][0] + 6)
      .attr("y", (_, index) => tips[index][1] + (index === 0 ? 16 : -6));

    input.value = String(progress);
    const rows = matrix.map(row => "[" + row.map(value => Number(value.toFixed(2))).join(", ") + "]");
    readout.value = "A = [" + rows.join(", ") + "]";
  }

  function seek(t) {
    progress = Math.min(1, Math.max(0, t));
    render();
  }
  function onInput() { seek(input.valueAsNumber); }
  input.addEventListener("input", onInput);
  render();
  return {
    seek,
    resize(next) { view = next; render(); },
    dispose() { input.removeEventListener("input", onInput); root.replaceChildren(); },
  };
}`,
};
