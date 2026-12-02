# 749 Tailwind 的位移过渡用 translate

## 现象

手机阅读工具条用 `translate-y-*` 和 `opacity-*` 进出屏幕。用 `transition-[transform,opacity]` 时透明度渐变，位置在第一帧就跳到终点。Chromium 的 `getAnimations()` 也只列出 `opacity`。

## 原因

Tailwind v4 的 `translate-y-*` 改的是 CSS 独立属性 `translate`。任意值写法 `transition-[transform,opacity]` 按字面生成属性列表，`transform` 不会覆盖 `translate`。

## 解法

同时滑动和淡入淡出时用 `transition-[translate,opacity]`。只做变换时可以用 `transition-transform`，它的内置列表包含 `translate`。复测时在关闭减少动态效果后确认 `getAnimations()` 同时列出 `translate` 和 `opacity`。
