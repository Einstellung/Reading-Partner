# cargo 不肯测带 dev-dependencies 的 vendor 插件

现象：给 `src-tauri/vendor/tauri-plugin-http` 的单测加了 `[dev-dependencies]`（tokio 的 net/rt），在 `src-tauri` 下跑 `cargo test -p tauri-plugin-http` 直接报 `package tauri-plugin-http cannot be tested because it requires dev-dependencies and is not a member of the workspace`；加 `--features` 也报 `cannot specify features for packages outside of workspace`。

原因：vendor 的插件经 `[patch.crates-io]` 进图，是依赖不是 workspace 成员。cargo 只给成员解析 dev-dependencies，非成员只能用正常依赖编测试，特性也只能沿用 app 图里统一出来的那套。

解法：不加 dev-dependencies。app 图里 tokio 早已开了 `rt`/`net`/`io-util`/`time`（tauri、reqwest、hyper 带进来），单测直接用，`cargo test -p tauri-plugin-http` 就能跑，`Cargo.lock` 也不动。代价是这个 crate 单独拿出去编不过测试，模块顶上写了注释。
