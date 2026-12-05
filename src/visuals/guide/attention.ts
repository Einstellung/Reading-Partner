import type { VisualSpec } from "../contract";

export const attention: VisualSpec = {
  libraries: [],
  caption: "小猫追球｜缩放点积注意力（示例）",
  summary: "从查询词对应的那一行看它如何分配注意力。每一格由两个向量的缩放点积经逐行 softmax 算出。",
  data: null,
  code: `
function mount({ root, data, libs, viewport }) {
  const tokens = ["小猫", "追", "球"];
  const vectors = [[1, 0], [1, 1], [0, 1]];
  const queries = vectors;
  const keys = vectors;
  const weights = queries.map(query => {
    const scores = keys.map(key =>
      query.reduce((dot, value, index) => dot + value * key[index], 0) / Math.sqrt(query.length));
    const max = Math.max(...scores);
    const exponentials = scores.map(score => Math.exp(score - max));
    const sum = exponentials.reduce((total, value) => total + value, 0);
    return exponentials.map(value => value / sum);
  });

  root.innerHTML = \`
    <style>
      .attention {
        box-sizing: border-box; padding: 16px; display: grid; gap: 8px;
        grid-template-rows: 20px minmax(0, 1fr) auto;
        background: var(--viz-bg); color: var(--viz-fg); font: 14px/20px system-ui, sans-serif;
      }
      .attention-title { margin: 0; font-weight: 650; }
      .attention-title span { color: var(--viz-muted); font-weight: 400; }
      .attention table {
        table-layout: fixed; border-spacing: 4px; justify-self: center; align-self: center;
        text-align: center; font-variant-numeric: tabular-nums;
      }
      .attention th, .attention td { padding: 0 2px; }
      .attention th { font-weight: 500; }
      .attention-axis-label { color: var(--viz-muted); }
      .attention td { border: 1px solid var(--viz-line); border-radius: 4px; }
      .attention .selected th { color: var(--viz-accent); font-weight: 700; }
      .attention .selected td { border-color: var(--viz-accent); }
      .attention-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .attention select {
        box-sizing: border-box; min-width: 84px; height: 44px; padding: 0 8px; font: inherit;
        background: var(--viz-bg); color: var(--viz-fg); border: 1px solid var(--viz-line); border-radius: 6px;
      }
      .attention select:focus-visible { outline: 2px solid var(--viz-accent); outline-offset: -2px; }
    </style>
    <div class="attention">
      <p class="attention-title">小猫追球 <span>· 示例</span></p>
      <table aria-label="Attention weights by query row and key column">
        <thead><tr><th class="attention-axis-label" scope="col">Q / K</th></tr></thead>
        <tbody></tbody>
      </table>
      <div class="attention-controls">
        <label for="attention-query">Query token</label>
        <select id="attention-query"></select>
      </div>
    </div>\`;
  const panel = root.querySelector(".attention");
  const table = panel.querySelector("table");
  const select = panel.querySelector("select");
  tokens.forEach((token, index) => {
    const header = document.createElement("th");
    header.scope = "col";
    header.textContent = token;
    table.tHead.rows[0].append(header);
    select.add(new Option(token, String(index)));
  });
  const rows = weights.map((weightRow, index) => {
    const row = table.tBodies[0].insertRow();
    row.className = "";
    const header = document.createElement("th");
    header.scope = "row";
    header.textContent = tokens[index];
    row.append(header);
    for (const weight of weightRow) {
      const cell = row.insertCell();
      cell.textContent = (weight * 100).toFixed(1) + "%";
      cell.style.backgroundColor =
        "color-mix(in srgb, var(--viz-accent) " + weight * 65 + "%, var(--viz-bg))";
    }
    return row;
  });
  let queryIndex = 0;

  function render() {
    select.value = String(queryIndex);
    rows.forEach((row, index) => {
      const selected = index === queryIndex;
      row.classList.toggle("selected", selected);
      row.setAttribute("aria-current", String(selected));
    });
  }
  function selectQuery(index) {
    queryIndex = index;
    render();
  }
  function onInput() { selectQuery(select.selectedIndex); }
  function resize(view) {
    panel.style.height = view.height + "px";
    table.style.width = Math.min(420, view.width - 32) + "px";
    table.style.height = Math.min(240, view.height - 112) + "px";
  }
  select.addEventListener("input", onInput);
  resize(viewport);
  render();
  return {
    resize,
    seek(t) { selectQuery(Math.round(Math.min(1, Math.max(0, t)) * (tokens.length - 1))); },
    dispose() { select.removeEventListener("input", onInput); root.replaceChildren(); },
  };
}`,
};
