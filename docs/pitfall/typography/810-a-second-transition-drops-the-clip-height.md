# 两条 `transition-[…]` 叠加时，裁剪高度丢了过渡

## 现象

无头 Chromium 模拟 iPad 横屏时，Lumen 挂断后第 56 毫秒，裁剪盒高度已从 190px 掉到 76px。角色还在缩，盒底在 y=158px，裁剪边已收到了 y=84px。

## 原因

同一个裁剪盒经 `cn()` 合并了 `motion-safe:transition-[height]` 和后面的 `motion-safe:transition-[opacity,visibility]`。后者替换了前者，浏览器计算出的过渡属性只有 `opacity, visibility`。

## 解法

在同一条 `motion-safe:transition-[height,opacity,visibility]` 里声明全部属性，让裁剪高度和角色一起过渡 360ms。修改后第 57 毫秒实测裁剪边在 y=170px，仍罩住盒底在 y=158px 的角色。
