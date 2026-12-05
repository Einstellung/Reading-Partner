import type { VisualSpec } from "../contract";

export const cube: VisualSpec = {
  libraries: ["three"],
  caption: "单位立方体的三维剪切（示例）",
  summary: "保留原立方体与坐标轴，用同一张 3×3 矩阵变换八个顶点。拖动滑块时，改变的是高处各点的横坐标。",
  data: null,
  code: `
function mount({ root, data, libs, viewport }) {
  const THREE = libs.THREE;
  const start = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const end = [[1, 1, 0], [0, 1, 0], [0, 0, 1]];
  root.innerHTML = \`
    <style>
      .cube {
        box-sizing: border-box; padding: 16px; display: grid; gap: 8px;
        background: var(--viz-bg); color: var(--viz-fg); font: 14px/20px system-ui, sans-serif;
      }
      .cube-reference { display: flex; gap: 8px; align-items: center; color: var(--viz-muted); }
      .cube-reference::before { content: ""; width: 16px; border-top: 2px dashed var(--viz-line); }
      .cube-stage { position: relative; }
      .cube-stage canvas { display: block; width: 100%; height: 100%; }
      .cube-axis {
        position: absolute; pointer-events: none; transform: translate(-50%, -50%);
        background: var(--viz-bg); padding: 0 2px; border-radius: 3px;
      }
      .cube-matrix { justify-self: center; font: 14px/20px ui-monospace, monospace; }
      .cube-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .cube-controls input { margin: 0; flex: 1; min-width: 80px; height: 44px; accent-color: var(--viz-accent); }
      .cube-controls input:focus-visible { outline: 2px solid var(--viz-accent); outline-offset: -2px; }
    </style>
    <div class="cube">
      <span class="cube-reference">Original cube · 示例</span>
      <div class="cube-stage" role="img" aria-label="Original and sheared unit cubes on x, y and z axes"></div>
      <output class="cube-matrix" for="cube-progress"></output>
      <div class="cube-controls">
        <label for="cube-progress">Shear</label>
        <input id="cube-progress" type="range" min="0" max="1" step="any" value="0">
      </div>
    </div>\`;
  const stage = root.querySelector(".cube-stage");
  const input = root.querySelector("input");
  const readout = root.querySelector("output");
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.domElement.setAttribute("data-viz-overlap", "allow");
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
  const target = new THREE.Vector3(0.65, 0.55, 0.55);
  const direction = new THREE.Vector3(3, 2.3, 4).normalize();
  const origin = new THREE.Vector3(0, 0, 0);
  const axisTips = [[2.2, 0, 0], [0, 1.55, 0], [0, 0, 1.55]].map(point => new THREE.Vector3(...point));
  const axisNames = ["x", "y", "z"].map(name => {
    const label = document.createElement("span");
    label.className = "cube-axis";
    label.textContent = name;
    stage.append(label);
    return label;
  });
  const corners = Array.from({ length: 8 }, (_, index) =>
    new THREE.Vector3(index & 1, (index >> 1) & 1, (index >> 2) & 1));
  const edgePoints = corners.flatMap((point, index) =>
    [1, 2, 4].filter(bit => (index & bit) === 0).flatMap(bit => [point, corners[index | bit]]));
  const geometry = new THREE.BufferGeometry().setFromPoints(edgePoints);
  const axes = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(axisTips.flatMap(tip => [origin, tip])),
    new THREE.LineBasicMaterial({ depthTest: false }),
  );
  const original = new THREE.LineSegments(geometry, new THREE.LineDashedMaterial({
    dashSize: 0.06, gapSize: 0.035, depthTest: false,
  }));
  original.computeLineDistances();
  const transformed = new THREE.LineSegments(geometry.clone(), new THREE.LineBasicMaterial({ depthTest: false }));
  transformed.frustumCulled = false;
  // Always draw the active edges last, including where the cubes coincide at identity.
  transformed.renderOrder = 1;
  scene.add(axes, original, transformed);
  let progress = 0;
  let width;
  let height;

  function render() {
    const rows = start.map((row, i) => row.map((value, j) => value + (end[i][j] - value) * progress));
    const matrix = new THREE.Matrix3().set(...rows.flat());
    const positions = transformed.geometry.getAttribute("position");
    const transformedPoint = new THREE.Vector3();
    edgePoints.forEach((point, index) => {
      transformedPoint.copy(point).applyMatrix3(matrix);
      positions.setXYZ(index, transformedPoint.x, transformedPoint.y, transformedPoint.z);
    });
    positions.needsUpdate = true;
    renderer.render(scene, camera);
    const offsets = [[-9, 6], [0, -10], [9, 6]];
    axisTips.forEach((tip, index) => {
      const projection = tip.clone().project(camera);
      const [dx, dy] = offsets[index];
      axisNames[index].style.left = ((projection.x + 1) * width / 2 + dx) + "px";
      axisNames[index].style.top = ((1 - projection.y) * height / 2 + dy) + "px";
    });
    input.value = String(progress);
    readout.value = "A = [" + rows.map(row =>
      "[" + row.map(value => Number(value.toFixed(2))).join(",") + "]").join(",") + "]";
  }

  function resize(view) {
    width = view.width - 32;
    height = view.height - 140;
    stage.style.width = width + "px";
    stage.style.height = height + "px";
    const palette = getComputedStyle(root);
    const themeColor = name => palette.getPropertyValue("--viz-" + name).trim();
    renderer.setClearColor(themeColor("bg"));
    axes.material.color.set(themeColor("muted"));
    original.material.color.set(themeColor("line"));
    transformed.material.color.set(themeColor("accent"));
    renderer.setPixelRatio(Math.min(2, view.pixelRatio));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.position.copy(target).addScaledVector(direction, 4.8 * Math.max(1, 1.2 / camera.aspect));
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    render();
  }
  function seek(t) {
    progress = Math.min(1, Math.max(0, t));
    render();
  }
  function onInput() { seek(input.valueAsNumber); }
  input.addEventListener("input", onInput);
  resize(viewport);
  return {
    resize,
    seek,
    dispose() {
      input.removeEventListener("input", onInput);
      scene.traverse(object => {
        object.geometry?.dispose();
        object.material?.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
      root.replaceChildren();
    },
  };
}`,
};
