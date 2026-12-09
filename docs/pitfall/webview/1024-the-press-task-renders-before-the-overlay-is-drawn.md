# 按下的那个任务里的 React 渲染把覆盖层的第一帧往后推

## 现象

开书改成按下时建覆盖层、用 WAAPI 只动 transform 和 opacity 之后，桌面点「Continue reading」，覆盖层在 click 里 3 ms 就建好了，屏幕上第一帧动作却在点击后 45–80 ms 才出现。long-animation-frame 显示点击那一帧有一个 59 ms 的 `onclick` 脚本，覆盖层本身（量封面、复制封面、起动画）只占 3 ms。手机上点封面同样：`MessagePort.onmessage` 52 ms 排在覆盖层的第一帧前面。

## 原因

click 是离散事件，事件里的 setState（换当前专题、会话第一次报书名后在同一串微任务里 `setTitle`）由 React 在任务末尾同步渲染整个阅读器或整个首页。浏览器要等这个任务跑完才出下一帧，WAAPI 动画也要等那一帧提交后才交给合成器。交出去以后就不怕了：之后阅读器首次渲染、PDFium 出图的 150 ms 主线程任务期间，截帧间隔仍是 8–17 ms，封面一直在动。

另外 Material 的 emphasized 曲线 `cubic-bezier(0.2, 0, 0, 1)` 起点速度是零，前 16 ms 只走 1%，第一帧看起来没动。

## 解法

按下的任务只建覆盖层、起动画。其余的事（换当前专题、会话往下走、把阅读器提交上去）等 scrim 淡到不透明再做（`book-flight/flight.ts` 的 `presented` 和 `commit`），这时动画早已交给合成器，底下的变化也被盖住；会话先于阅读器挂书页时用 `flushBookOpen()` 把等着的阅读器先提交。动画从 32 ms 起播。验收看 long-animation-frame 的 `scripts` 排在哪一帧，以及长任务期间截帧间隔有没有断。
