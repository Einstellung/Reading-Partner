# 复制出来的页面图画成破图

## 现象

阅读器侧栏开合改成用页面区的副本（`cloneNode(true)`）承载动画之后，PDF 的副本在整段动画里是一格格破图图标和灰色分块线，页面内容全无。同样的副本对 EPUB 外的其他 DOM 都正常。

## 原因

渲染层和分块层（`@embedpdf/plugin-render`、`plugin-tiling` 的 React 组件）把每张光栅图做成 `blob:` URL 交给 `<img>`，并在 `onLoad` 里立刻 `URL.revokeObjectURL`。原图已经解码，继续显示；复制出来的 `<img>` 要按同一个 URL 重新加载，URL 已作废，于是是破图。HTML 的 available images 缓存在这里接不住。

## 解法

副本里的每个 `<img>` 换成 `<canvas>`，用 `drawImage(原图)` 把原图已解码的像素画进去，类名和行内样式照抄（`reader/reader-panel-transition.ts` 的 `paintImages`）。`drawImage` 会当场同步解码，屏幕外的分块也画就是几十毫秒的长任务，所以只画副本在动画里会露出来的那部分。

副本要在没有窗口的文档里做（`document.implementation.createHTMLDocument("").importNode(el, true)`），换完 canvas 再 `adoptNode` 进页面：在页面文档里 `cloneNode`，复制出的 `<img>` 当场去取已作废的 URL，WebKit 每张图记一条 `WebKitBlobResource error 1` 的加载失败。没有窗口的文档里图片不加载。
