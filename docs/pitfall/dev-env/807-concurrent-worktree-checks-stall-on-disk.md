# 807 多个 worktree 同时验收时，磁盘争用拖到超时

## 现象

同一块磁盘上的多个 worktree 同时在跑验收。无头 Firefox 并行打开五个演示上下文，等页面加载 30 秒超时。`scripts/t.sh` 也报 `memory/distill` 用例超过 5 秒限制，日志里这些用例实际耗时 19–66 秒。

## 原因

当时 `/proc/pressure/io` 的 `some` 约为 90–95%，Bun 和 Firefox 进程都在等 `jbd2` 文件系统日志。即使用假模型，`tests/support/scripted-runner.ts` 仍会在临时目录开真实 SQLite 库，测试宿主 `tests/platform/app/durable-sqlite-host.ts` 用的是 WAL 模式。

## 解法

无头验收逐个打开页面，等到目标标题出现再检查。三个视口和两组补充用例复验均通过。等主机 I/O 压力开始回落后，在 scratch 下用本次独立的 `TMPDIR` 原样重跑 `scripts/t.sh`，108.61 秒结束，8355 通过、1 跳过、0 失败，退出码 0。
