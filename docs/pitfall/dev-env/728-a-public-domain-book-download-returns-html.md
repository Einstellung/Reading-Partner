# 728 下载公版书拿到的 .epub 其实是 HTML 页

## 现象

给演示模式下 Frankenstein，`curl -L -o x.epub` 成功退出，文件也有几 KB 到几十 KB，但 `file x.epub` 报 `HTML document` / `XML 1.0 document`，阅读器打不开。

## 原因

- gutenberg.org 主站维护时，`/cache/epub/<id>/pg<id>.epub` 回的是 200 的 HTML 维护页，不是 404。
- Standard Ebooks 的下载链接带 `?source=download` 时回的是「Your Download Has Started!」落地页，真文件由页面里的脚本再去取。

## 解法

下载后先 `file` 核一遍是 `EPUB document` / Zip 再用。Gutenberg 走 pglaf 镜像：`https://gutenberg.pglaf.org/cache/epub/<id>/pg<id>.epub`（备选 `aleph.pglaf.org`），主站维护时它照常给文件。
