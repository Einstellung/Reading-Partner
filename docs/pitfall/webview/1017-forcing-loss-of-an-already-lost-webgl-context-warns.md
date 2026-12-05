# 重复释放同一个 WebGL 上下文会产生警告

## 现象

无头 Chromium 156.0.8078.4 跑立方体剪切图预检，320 和 680 CSS px 各测深浅两色。4 个沙盒 iframe 均通过预检。卸载时每帧报一次 `WebGL: INVALID_OPERATION: loseContext: context already lost`。给兜底清理加上上下文检查后，同一轮 4 个 iframe 均正常卸载，警告从 4 次降到 0 次。

## 原因

示例的 `dispose()` 主动调用 `renderer.forceContextLoss()`。帧运行时接着清理自己追踪的 renderer，再对同一个上下文调用 `forceContextLoss()`。直接从 Canvas 获取 WebGL 的路径也有一层兜底清理。

## 解法

帧运行时保留对 renderer 和 Canvas 上下文的兜底清理。在调用 `forceContextLoss()` 或 `WEBGL_lose_context.loseContext()` 前读取 `isContextLost()`，只释放仍有效的上下文。图自身的 `dispose()` 继续清理几何体、材质和 renderer。
