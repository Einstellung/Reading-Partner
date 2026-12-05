# 完全离开视口的沙盒 iframe 会停掉动画帧回调

## 现象

无头 Chromium 156.0.8078.4 里，`sandbox="allow-scripts"` 的 `srcdoc` iframe 固定为 320×240 CSS px。每种摆法在帧内累计 500 ms 的 `requestAnimationFrame` 回调。

| 摆法 | 帧内视口 | 回调次数 |
|---|---|---:|
| 整帧移出视口 | 320×240 | 0–1 |
| `clip-path: inset(100%)` | 320×240 | 0–1 |
| `display: none` | 0×0 | 0–1 |
| `opacity: 0`，保留 1 CSS px 的视口交集 | 320×240 | 30 |
| 同源对照，整帧移出视口 | 320×240 | 30 |

## 原因

Chromium 会对完全移出视口的跨源帧限制渲染更新。沙盒 iframe 是不透明来源，即使文档来自 `srcdoc` 也会受限。移出后 `document.visibilityState` 仍是 `visible`，单看该值和宽高发现不了回调已停。

## 解法

预检把 iframe 附在页面上，用固定定位使底边落在视口内 1 CSS px，设置 `opacity: 0` 和 `pointer-events: none`。帧保留真实宽高，同时仍有视口交集。用帧内回调确认首帧和采样时序。
