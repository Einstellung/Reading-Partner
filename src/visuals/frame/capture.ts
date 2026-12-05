const SVG = "http://www.w3.org/2000/svg";
const HTML = "http://www.w3.org/1999/xhtml";

function cloneForImage(root: HTMLElement): HTMLElement {
  const clone = root.cloneNode(true) as HTMLElement;
  for (const element of clone.querySelectorAll("script,iframe,object,embed")) element.remove();
  const canvas = root.querySelector("canvas");
  const canvasCopy = clone.querySelector("canvas");
  if (canvas?.width && canvas.height && canvasCopy) {
    // A cloned canvas retains its layout but has an empty drawing buffer.
    canvasCopy.style.backgroundImage = `url("${canvas.toDataURL("image/png")}")`;
    canvasCopy.style.backgroundSize = "100% 100%";
    canvasCopy.style.backgroundOrigin = "content-box";
    canvasCopy.style.backgroundRepeat = "no-repeat";
  }
  const controls = root.querySelectorAll("input,select,textarea");
  const copies = clone.querySelectorAll("input,select,textarea");
  for (const [index, element] of Array.from(controls).entries()) {
    const copy = copies[index];
    if (element instanceof HTMLInputElement) {
      copy.setAttribute("value", element.value);
      copy.toggleAttribute("checked", element.checked);
    } else if (element instanceof HTMLSelectElement) {
      for (const [index, option] of Array.from(copy.querySelectorAll("option")).entries()) {
        option.toggleAttribute("selected", element.options[index].selected);
      }
    } else if (element instanceof HTMLTextAreaElement) {
      copy.textContent = element.value;
    }
  }
  return clone;
}

function serialize(root: HTMLElement, width: number, height: number): string {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  const foreign = document.createElementNS(SVG, "foreignObject");
  foreign.setAttribute("width", "100%");
  foreign.setAttribute("height", "100%");
  const html = document.createElementNS(HTML, "html");
  html.style.cssText = document.documentElement.style.cssText;
  const head = document.createElementNS(HTML, "head");
  const style = document.createElementNS(HTML, "style");
  style.textContent = [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])]
    .flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)).join("\n");
  head.append(style);
  const body = document.createElementNS(HTML, "body");
  body.style.cssText = document.body.style.cssText;
  body.append(cloneForImage(root));
  html.append(head, body);
  foreign.append(html);
  svg.append(foreign);
  return new XMLSerializer().serializeToString(svg);
}

export async function captureFrame(root: HTMLElement): Promise<{ png: string; width: number; height: number }> {
  const width = root.clientWidth;
  const height = root.clientHeight;
  // A self-contained, inactive SVG image can carry the frame's HTML and CSS, including data fonts.
  const image = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("The first frame could not be rasterized"));
  });
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialize(root, width, height))}`;
  await loaded;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("PNG capture is unavailable");
  context.drawImage(image, 0, 0);
  return { png: canvas.toDataURL("image/png"), width, height };
}
