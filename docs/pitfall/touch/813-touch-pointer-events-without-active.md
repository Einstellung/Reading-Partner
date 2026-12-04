# 813 触摸按下收到 pointerdown，按钮仍然没有进入 :active

## 现象

在 Chromium 无头演示的手机和 iPad 视口，用 CDP `Input.dispatchTouchEvent` 按住真实的通话键和侧栏行。按钮收到 `pointerType: "touch"` 的 `pointerdown`，但按住 500ms 期间 `matches(":active")` 一直是 `false`，按下缩放没有出现。给按钮加 `touch-action: manipulation` 也一样。再用 `Input.synthesizeTapGesture` 按住通话键 450ms，仍能收到触摸指针事件，`:active` 仍未生效。

## 原因

指针事件已经落在按钮上，浏览器的 CSS `:active` 状态却没有同步。只测鼠标的 `:active` 会漏掉这条触摸路径。

## 解法

共享 `Button` 收到主触点的 `pointerdown` 时设置 `data-touch-pressed`，在 `pointerup`、`pointercancel` 或 `lostpointercapture` 时清掉。CSS 在 `:active` 或有此标记时应用缩放，动效仍受 `prefers-reduced-motion` 控制。用触摸事件复测按住时的 `scale`、放开及取消后的复位，再看点击是否照常触发。
