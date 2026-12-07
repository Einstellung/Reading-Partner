# run 的 progress 行落后于它正在调的工具，最多 30 秒

## 现象

演示模式 `lumen-poses` 场景实测：后台 think run 先调 `web_search`，三秒后调 `read_page`。`back.tasks()` 里这条任务的 `progress` 在整个 run 里一直是 `web_search (round 1)`，按 progress 行解析工具名、每 500 ms 轮询一次的卢明姿势始终停在敲电脑，捧书那一段不出现。

## 原因

`legion/runner/runner.ts` 的 reporter 每个 run 每 `REPORT_THROTTLE_MS`（30 s）最多写一次盘，第一次报告必写，窗口内后面的报告只留在内存里。`reportTool` 也走这条路，所以 progress 行是给跨设备看进度的，不跟随单个工具。

## 解法

要实时知道 run 在调哪个工具，用 `Runner.toolOf(runId)`：本机执行的 run 在内存里记着当前工具，换工具时通过 `subscribe` 通知，不写盘、不节流。别的设备上跑的 run 拿不到，返回 null。
