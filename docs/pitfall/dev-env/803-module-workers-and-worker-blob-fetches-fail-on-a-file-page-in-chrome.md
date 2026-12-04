# 803 file:// 页面里，Chrome 起不来 blob: 的 module worker，worker 里也 fetch 不到页面的 blob: URL

## 现象

演示打包页（`scripts/demo-pack/`）双击打开，Firefox 里 PDF 马上出页；Chromium 里首页书卡要等 15 秒才有缩略图，控制台是 `PDFium worker unavailable; rasterising on the main thread: no answer from the PDFium worker in 15000ms`。没有别的报错。

## 原因

file:// 页面是不透明源（origin `null`）。在这个源下，Chromium 实测：

- `new Worker(blobUrl)` 的经典 worker 能起来；`new Worker(blobUrl, { type: "module" })` 直接触发 `error` 事件（事件里没有 message）。EmbedPDF 的 PDFium worker 和 pdf.js 的 worker 都是 module worker。
- worker 里 `fetch` 页面建的 blob: URL 报 `TypeError: Failed to fetch`，所以就算 worker 起来了，wasm 也拿不到。

app 只等 worker 的回音，不看 `error` 事件，所以表现成 15 秒超时后退回主线程。Firefox 和 WebKitGTK 两条都没有这个限制。

## 解法

打包页的 `Worker` 垫片（`scripts/demo-pack/runtime/shims.ts`）：

- 能改成经典脚本的 module worker 就改：EmbedPDF 的 worker 源码是 app 用字符串拼的 Blob，垫片在 `Blob` 构造时记下文本；去掉结尾的 `export{...}`，`import.meta.url` 换成 `self.location.href`（`worker-source.ts`），以 `type: "classic"` 起。
- worker 里打包内的路径不走 blob: URL：页面在 worker 构造后第一条消息塞一个 MessagePort，worker 的 fetch 垫片经它向页面要字节，自己拼 `Response`。

验的时候 Firefox 和 Chromium 都要跑一遍：只在 Firefox 上验，这条看不出来。
