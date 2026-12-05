# 径向渐变只动 transform，WebKitGTK 空闲时仍持续占 CPU

## 现象

2026-12-04，Linux Tauri 的 Today 有继续阅读卡时，鼠标移开后 WebKitWebProcess 在 10 秒窗口平均占 38.6% 单核。打开同一本书静置，进程平均占 0.2%。Today 的 rAF 间隔 p95 仍为 17 ms，单看帧间隔看不出这笔常驻开销。

## 原因

同一张 Today、同一进程，唯一常驻动画 `home-hero-glow-drift` 在移动 630×300 的径向渐变。用 `document.getAnimations()` 只动这一项，每次等两秒后量 10 秒。正常 36.18%，加 `will-change: transform` 35.78%，暂停 0.20%，移除 0.00%，恢复 35.79%。这组对照隔离出光晕动画，无法单凭 CPU 样本区分重绘和合成各自占了多少。Xvfb 下走软件图形路径。

## 解法

Today 光晕用静态渐变。回归时同取 WebKitWebProcess 的 CPU 差值和 rAF 间隔。空闲 CPU 先在无页面探针时量一遍，避免探针唤醒每一帧。流式的单独测法见 [1006](../markdown/1006-streaming-math-rebuilds-completed-formulas.md)。

提交版在同一书架复测，Today 空闲 CPU 38.58% → 0.20%，阅读页 0.20% → 0.13%。开 rAF 探针时，Today 41.06% → 1.42%，两边的 rAF p95 都是 17 ms。
