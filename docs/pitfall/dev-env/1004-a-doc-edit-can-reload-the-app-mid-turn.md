# 保存 Markdown 会重载桌面应用并打断回合

## 现象

在隔离的 Linux 桌面实例验证划线对话画图时，保存 `docs/pitfall/README.md`，Vite 同时记录 `page reload docs/pitfall/README.md`。回合开始后约 27 秒发生页面导航，约 30 秒以 `aborted` 结束。日志已有 `read_pages` 和 `view_figure`，还没到 `draw_picture`，没有发出图片模型请求。

## 原因

当前 `vite.config.ts` 只忽略启动 checkout 自己的 `.claude` 目录，解决了[坑 403](./403-vite-in-an-agent-worktree-never-sees-edits.md)里通配符把整个 worktree 排除的问题。worktree 启动的 Vite 仍然监听自己的文件。这次 Markdown 改动触发整页重载，正在跑的回合随页面一起中止。

## 解法

用工作区外的临时配置启动验证专用 Vite，设置 `server.hmr: false` 和 `server.watch: null`。重启后确认页面重新导航、服务器返回的模块包含本轮改动，再发起验证回合。
