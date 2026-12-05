# 1009 点进沙箱 iframe 会让父窗口收到 blur

## 现象

无头 Chromium 和 WebKit 中，点击 `sandbox="allow-scripts"` 帧内的按钮，父页面都收到一次 `window.blur`。在回调内、微任务里和下一个定时器中，父页面的 `document.hasFocus()` 都是 `true`，`document.activeElement` 都是 `IFRAME`。

## 原因

焦点从父页面进入了子文档。父页面的窗口失去了直接焦点，整个应用仍持有焦点。收到 `blur` 就释放实时图会在读者开始操作时卸载帧。

## 解法

在父窗口的 `blur` 回调里核对 `document.hasFocus()`，焦点确实离开文档时才释放帧。`visibilitychange` 和 `pagehide` 继续处理隐藏和离开页面。
