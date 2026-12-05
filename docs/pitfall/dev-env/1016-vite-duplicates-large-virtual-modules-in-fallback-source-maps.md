# 1016 Vite 的回退 sourcemap 会重复生成模块里的长字符串

## 现象

Vite 5.4.21 开发服务器提供 `virtual:visual-frame-assets` 时，脚本、CSS 和内联字体组成的模块本身是 1,776,464 字节，HTTP 响应却有 9,107,975 字节。整个响应做 gzip 后还有 1,821,223 字节。

## 原因

插件的 `load` 钩子只返回 JavaScript 字符串时，Vite 为这个模块生成内联 sourcemap。回退 sourcemap 把模块原文复制进 `sourcesContent`，再把整张 map 编成 Base64。长字符串已经是构建产物，回退 map 只映射到同一份生成代码。

## 解法

生成模块的 `load` 返回 `{ code, map: { mappings: "" } }`，Vite 把空 `mappings` 识别为无需回退。加了三个许可声明后的同一路径响应为 1,779,286 字节，做 gzip 后为 648,861 字节。对 `@id/__x00__virtual:visual-frame-assets` 取响应，检查尾部的 `sourceMappingURL` 和响应大小。
