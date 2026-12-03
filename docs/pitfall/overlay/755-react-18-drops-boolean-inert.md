# React 18 不输出布尔值 inert

## 现象

在手机演示里，从设置打开 Lumen 对话后，`inert={true}` 没有禁用背后的设置内容。无头 Chromium 控制台提示把 `true` 传给了非布尔属性，TypeScript 也报 `div` 没有 `inert` 属性。

## 原因

浏览器支持 `HTMLElement.inert`，但本项目的 React 18 不把 `inert` 识别成 JSX 布尔属性。

## 解法

用 DOM ref 设置 `column.inert`，随对话的开关写入 `true` 或 `false`。设置内容列失去焦点和交互，放在同一个 Radix 模态里的 Lumen 和对话仍可操作。
