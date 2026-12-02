# 736 给手机壳的 `<main>` 加上内边距，屏幕不往下挪

## 现象

手机壳顶部正中放了 Lumen 之后，给 `PhoneApp` 的 `<main>` 加了 `paddingTop: 52`，想让首页、书架给他让出一行。截图里首页标题「Reading Partner」和右上角设置键照旧压在 Lumen 和电话键底下，看不出任何变化。

## 原因

`<main>` 里的每一屏都是 `absolute inset-0`（首页的滚动容器、书架、阅读器、meals）。绝对定位元素的 `inset` 相对包含块的 padding box 算，父元素的 `padding` 不会推开它们，只会推开普通流里的孩子，而 `<main>` 里没有普通流的孩子。

## 解法

不在 `<main>` 上加内边距。要让屏幕整体下移，就在 `<main>` 之前放一个真实的行（`flex-none`，高度 `PHONE_ROW_PX`），`<main>` 作为 `flex-1` 自然变矮，里面的 `absolute inset-0` 跟着下移；要和屏幕自己的顶栏合成一行，就由那一屏的顶栏画这一行（书架的 `Header` 读 `LumenRowContext`）。哪一屏走哪种由 `companion/phone-row.ts` 的 `phoneRowUse` 决定。
