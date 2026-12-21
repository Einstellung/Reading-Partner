# 1039 预检超时和后台取消被当成代码错误，烧掉模型的修改次数

## 现象

iPad 上一轮回答里三次 `render_visual` 全部失败，回复变成"交互图加载不出来"；另一轮前两次失败、第三次才过。线程文件不存工具结果的文字，设备上的失败原因没法回看；对照代码，宿主侧能造成这种结果的是 `Precheck exceeded 6000 ms.` 和 `runtime-error: Visual precheck was cancelled`，两者都与模型的代码无关。

## 原因

WKWebView 在 app 切到后台或忙时会停掉 iframe 的计时和渲染，预检跑不完；`visualBudget` 切后台时把排队等槽位的预检直接取消，抛的是普通 `AbortError`，`livePrecheck` 把它记成 `runtime-error`。工具层的外层计时器和预检内层预算都是 6000 ms，外层先到，内层带 `at`（卡在等槽位、mount 还是 probe）的 `timeout` 到不了模型。所有失败都走同一个 `reject()`：占掉一次草稿，并让模型"Correct the draft"。

## 解法

预算取消改抛 `VisualSlotUnavailable`，预检记成 `host-unavailable`。工具把只含 `timeout` / `host-unavailable` 的结果、外层截止、快照保存失败算作宿主问题：每轮前两次退回这次草稿，告诉模型 app 没能跑完检查、用同样的代码再调一次；超过两次照常计数，用完草稿仍给 NO_VISUAL。外层截止改成预算加 1000 ms，只兜底。见 `src/visuals/tool.ts`。
