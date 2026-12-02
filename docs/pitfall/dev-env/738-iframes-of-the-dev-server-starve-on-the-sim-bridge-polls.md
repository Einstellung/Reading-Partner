# 738 同一个 dev server 开六个页面，iframe 永远加载不出来

## 现象

演示模式的设备预览页（`/demo-devices.html`）里五个 iframe 全白。iframe 的 `document.readyState` 一直停在 `interactive`，body 是空的，module script 一个都没跑，控制台和网络面板都没有报错和失败请求。同一个 URL 单独打开一切正常。

## 原因

sim bridge 插件（`scripts/sim-bridge.ts`）往每个 dev HTML 页面注入一段客户端，它对 `/__sim/poll` 常驻一个长轮询。浏览器对同一 host:port 最多开 6 条 HTTP/1.1 连接：预览页自己加五个 iframe 正好 6 个长轮询，连接池占满，后面几百个模块请求只能排队，看上去是什么都没发生。

另一半：vite.config.ts 给所有页面加 `Cross-Origin-Embedder-Policy: require-corp`，在这个头下，别的端口（如 `?target=http://127.0.0.1:5193`）的 iframe 算跨源，会被拦。

## 解法

- `VITE_DEMO=1` 的服务器不装 sim bridge（演示在普通浏览器里跑，用不上模拟器通道）。
- 预览页由 `scripts/demo-devices.ts` 自己应答，不带 COOP/COEP；iframe 里的 app 页面照旧带。
- 同一 dev server 开多个标签页也会撞同一个上限：页面加载卡住又没有报错时，先数一下这个 host 上有几个常驻请求。
