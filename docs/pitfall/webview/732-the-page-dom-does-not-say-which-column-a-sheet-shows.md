# 732 从外层 DOM 读不出 EPUB 页卡片正在显示哪一段

## 现象

读书时进课堂要带上屏幕顶上那一段。桌面和 iPad 的 EPUB 翻页阅读区里，Frankenstein 第 5 章屏幕顶上是 "How can I describe…"，带进对话的却是上一段 "It was on a dreary night…"；飞行动画从阅读区顶部一条起飞，不从那段原位置。

## 原因

页卡片（`reading/epub/paged/page-card.ts`）的 shadow root 里装的是整篇 spine 文档，用 CSS 多栏排开，再整体 `translateX` 把这一页那一栏移进卡片的裁剪框。别的栏照样排版、照样有盒子，只是被卡片的 `overflow:hidden` 裁掉。从外面拿 `querySelectorAll` 遍历段落、按 `getBoundingClientRect` 判"在不在屏幕上"，相邻栏的段落和本栏段落在同一高度、横向又落在窗口范围内（fit-width 下卡片几乎和窗口一样宽），于是上一页的段落被当成屏幕顶上那段；跨栏的段落外接框横跨两栏，高度也不对。交接里说的"找不到开放的 shadow root"不成立，卡片的 shadow root 是 open 的，问题出在读到的盒子不等于看见的字。

## 解法

不在外层 DOM 猜，让阅读器视图自己回答：`ViewInstance.topPassage`（`platform/app/reader-contract.ts`）。EPUB 页卡片用自己的树和自己的正文框（`BODY_BOX` 换算到视口）判每一行在不在这张卡片上（`reading/epub/top-passage-dom.ts`），同一篇文档出现在两张卡片上时按行合并；手机滚动和翻页视图同样走这份契约；PDF 用 PDFium 的文本几何切段（`reading/engine/pdf-passage.ts`）。哪段算"顶部第一段"由 `reading/engine/top-passage.ts` 统一判：首行一半以上在视口内，或在屏幕上的行高之和超过整段一半。取不到才退回整页文本第一段和阅读区顶部起飞。
