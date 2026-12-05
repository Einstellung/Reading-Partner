# 1008 Tauri 的脚本哈希会让 srcdoc 的内联脚本失效

## 现象

Chromium 和无头 WebKit 里，带 `sandbox="allow-scripts"` 的 `srcdoc` 在演示环境正常执行。用同一份父页面 CSP，只向 `script-src` 加一个打包脚本的 SHA-256，两个浏览器的帧都没有发出消息。父 CSP 通过响应头或 meta 写入，结果相同。

## 原因

`srcdoc` 继承父页面的 CSP。Tauri 打包时会给父页面的 `script-src` 加入静态 JS 的哈希。有哈希时，同一指令里的 `'unsafe-inline'` 失效。帧内的 CSP 只能继续收紧，所以在帧内再写一次 `'unsafe-inline'` 也无法执行动态生成的脚本。

## 解法

利用 Tauri 给 `script[src^='http']` 发放的 nonce。父页面放一个 `type="application/json"` 的空脚本标记，从其 `.nonce` 把值传给帧内的 `script-src` 和脚本标签。两个浏览器都重新收到帧消息，帧的 origin 仍是 `null`，标记没有发出网络请求。演示环境没有 Tauri 注入的 nonce，沿用帧内的 `'unsafe-inline'`。
