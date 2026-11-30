# worktree 里没装依赖时，测试和类型检查用的是主 checkout 的 node_modules

## 现象

新开的 `.claude/worktrees/<name>/` 里没有 `node_modules`，`scripts/t.sh` 照样能跑、能绿，`bun run typecheck` 却在没动过的文件里报一串错：`@earendil-works/chord/context` 不导出 `Context`、`SqliteExecutor` 上没有 `runCounted`、`ToolExecutionResult` 没有 `output`。看上去像分支上的代码坏了。

## 原因

worktree 在主 checkout 的目录底下，模块解析一路往上找到主 checkout 的 `node_modules`。那份是按主 checkout 自己的 `bun.lock` 装的，主 checkout 落后于 origin 是常态，于是测试和类型检查都跑在旧版本的依赖上。测试没碰到那几处 API 差异，所以不红；类型检查碰到了。

## 解法

开工先在 worktree 里跑 `bun install --frozen-lockfile`，它只写 worktree 自己的 `node_modules`，不动主 checkout。之后 `ls -ld node_modules` 应在 worktree 里存在，再跑测试和类型检查。
