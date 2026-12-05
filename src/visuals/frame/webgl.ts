interface Disposable {
  dispose(): void;
}

interface Material extends Disposable {
  uniforms?: Record<string, { value: unknown }>;
}

interface SceneObject {
  geometry?: Disposable;
  material?: Material | Material[];
}

interface Scene {
  traverse(visit: (object: SceneObject) => void): void;
  background?: unknown;
  environment?: unknown;
}

interface Renderer extends Disposable {
  render(scene: Scene, camera: unknown): void;
  forceContextLoss(): void;
  getContext(): WebGLRenderingContext | WebGL2RenderingContext;
  setPixelRatio(ratio: number): void;
}

interface ThreeLibrary {
  WebGLRenderer: new (options?: Record<string, unknown>) => Renderer;
  OrbitControls: new (...args: unknown[]) => Disposable;
}

function texture(value: unknown): value is Disposable {
  return typeof value === "object" && value !== null && "isTexture" in value && value.isTexture === true;
}

/** Enforce loss of GPU resources even when the visual's own dispose is incomplete. */
export function manageThree(three: ThreeLibrary, maximumPixelRatio: () => number) {
  const renderers = new Set<Renderer>();
  const scenes = new Set<Scene>();
  const controls = new Set<Disposable>();
  const report = (action: () => void) => {
    try {
      action();
    } catch (error) {
      console.warn("Visual resource cleanup failed", error);
    }
  };
  return {
    library: {
      ...three,
      WebGLRenderer: class extends three.WebGLRenderer {
        constructor(options?: Record<string, unknown>) {
          super({ ...options, preserveDrawingBuffer: true });
          renderers.add(this);
          const render = this.render.bind(this);
          this.render = (scene, camera) => {
            scenes.add(scene);
            render(scene, camera);
          };
          const setRatio = this.setPixelRatio.bind(this);
          this.setPixelRatio = (ratio) => setRatio(Number.isFinite(ratio) ? Math.min(maximumPixelRatio(), Math.max(1, ratio)) : 1);
        }
      },
      OrbitControls: class extends three.OrbitControls {
        constructor(...args: unknown[]) {
          super(...args);
          controls.add(this);
        }
      },
    },
    dispose() {
      const resources = new Set<Disposable>();
      const addTexture = (value: unknown) => { if (texture(value)) resources.add(value); };
      for (const scene of scenes) {
        addTexture(scene.background);
        addTexture(scene.environment);
        scene.traverse(({ geometry, material }) => {
          if (geometry) resources.add(geometry);
          for (const item of Array.isArray(material) ? material : material ? [material] : []) {
            resources.add(item);
            for (const value of Object.values(item)) addTexture(value);
            for (const uniform of Object.values(item.uniforms ?? {})) {
              if (Array.isArray(uniform.value)) uniform.value.forEach(addTexture);
              else addTexture(uniform.value);
            }
          }
        });
      }
      for (const control of controls) report(() => control.dispose());
      for (const resource of resources) report(() => resource.dispose());
      for (const renderer of renderers) {
        report(() => renderer.dispose());
        report(() => {
          if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
        });
      }
      controls.clear();
      resources.clear();
      scenes.clear();
      renderers.clear();
    },
  };
}

export function limitWebGL(allowed: boolean) {
  const getContext = HTMLCanvasElement.prototype.getContext;
  let webglCanvas: HTMLCanvasElement | undefined;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: object) {
    if (type === "webgl" || type === "webgl2" || type === "experimental-webgl") {
      if (!allowed || (webglCanvas && webglCanvas !== this)) return null;
      const context = Reflect.apply(getContext, this, [type, { ...options, preserveDrawingBuffer: true }]);
      if (context) webglCanvas = this;
      return context;
    }
    return Reflect.apply(getContext, this, [type, options]);
  } as typeof getContext;
  return () => {
    // A visual may have called getContext directly instead of creating a renderer.
    const context = webglCanvas?.getContext("webgl2") ?? webglCanvas?.getContext("webgl");
    if (context && !context.isContextLost()) context.getExtension("WEBGL_lose_context")?.loseContext();
    webglCanvas = undefined;
  };
}
