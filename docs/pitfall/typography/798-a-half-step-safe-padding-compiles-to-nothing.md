# 798 半档的 pb-safe-1.5 什么都不生成

## 现象

给阅读侧栏底部加一行页码时写了 `pt-1.5 pb-safe-1.5`，截图里字贴着屏幕下沿：行高 23px，正好是上边 6px + 行高 16px + 边线 1px，下边距是 0。没有警告，构建照过。

## 原因

`src/styles.css` 里 `pt-safe-*` / `pb-safe-*` / `pl-safe-*` / `pr-safe-*` / `bottom-safe-*` 用 `--value(integer)` 取数字，Tailwind v4 只认整数，`1.5` 这种半档不匹配，整个类不生成。Tailwind 自带的 `pb-1.5` 照常能用，所以写的时候看不出区别。

## 解法

`-safe-*` 只写整数档（`pb-safe-2`、`bottom-safe-6`）。要半档就先查 `dist/assets/*.css` 或浏览器计算样式里真有这条规则，再用。
