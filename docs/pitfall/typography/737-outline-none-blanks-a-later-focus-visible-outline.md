# 先写 `outline-none`，后面的 `focus-visible:outline-2` 什么也画不出来

## 现象

给 Lumen 头像（LumenTop）做圆形焦点环，class 写成 `outline-none focus-visible:outline-2 focus-visible:outline-ring`。无头 Chromium 里 Tab 到头像，`document.activeElement` 确实是它，计算样式却是 `outline: none 2px`：宽度有了，线型是 none，环不出来。

## 原因

Tailwind v4 的 `outline-none` 不只是 `outline-style: none`，它还把 `--tw-outline-style` 设成 none。`outline-2` 写的是 `outline-style: var(--tw-outline-style); outline-width: 2px`，于是从同一个元素上读到的线型变量还是 none。v3 里 `outline-none` 是透明实线，没有这个牵连。

## 解法

去掉默认外框用 `outline-hidden`（透明实线，不碰变量），焦点态显式补 `focus-visible:outline-solid`。圆形靠元素自己的 `rounded-full`：outline 跟着 border-radius 走。验收读 `getComputedStyle(el).outlineStyle`，要是 `solid`。
