# 811 触摸按住时按钮不一定匹配 `:active`

## 现象

用 Chromium 的触摸模拟按住首页书封面时，`pointerdown` 和 `touchstart` 都到了按钮，但等 210 毫秒后 `matches(":active")` 仍是 `false`，按压变形没有出现。一个没有业务事件的原生按钮也能复现，`touch-action: manipulation` 下结果相同。鼠标按下时会匹配 `:active`。

## 原因

`:active` 是浏览器的激活状态。触摸手势在测试环境里还没完成激活时，按钮已经收到了接触事件。用 `(hover: none)` 或 `(pointer: coarse)` 改写 CSS 只会改变规则是否适用，不会改变这个状态。

## 解法

用主触摸指针的 `pointerdown` 标记按住，`pointerup`、`pointercancel` 或 `lostpointercapture` 清掉标记。CSS 同时接受标记和 `:active`，仍通过 `prefers-reduced-motion` 控制变形。保留原来的 `click` 负责打开书。
