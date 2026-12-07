# Reading-Partner

## 写作规范（文档和对话回复都适用）

- 直接写结论和做法。不写被否掉的方案，不写理由链。
- 不用 emoji。
- 不靠加粗造金句，不写口号，不用排比和对仗。
- 不写元评论："这很重要"、"这是最大的收获"、"值得注意的是"、"我认为这个不对称是故意的"。
- 短。一句话能说完就不写一段。同一件事不说第二遍。
- 结构不要过度。能用一段平铺直叙的，不拆成四个小标题。

## 语言

- 本项目源码公开（source-available，PolyForm-Strict）：README、commit message、代码注释、代码内标识符和 UI 文案一律英文。
- `docs/` 下的设计共识文档用中文（写给项目发起人自己看的）。
- 和用户的对话用中文。

## 工作方式

- 用户只和主会话说话。主会话负责讨论、拆任务、派 agent 执行，不自己埋头写大段代码；用户定了的事直接派，不再回头确认。
- 模型按任务复杂度选：改文档、改编号、改文案、照现成模式的小改动派 sonnet；跨模块的设计、并发和同步类 bug、需要读懂一大片代码再动手的派 opus。
- 改代码的 agent 各用独立 worktree，互不踩。交回来的结果主会话先看 diff、跑 `scripts/t.sh` 和 `bun run typecheck`，通过后再合进当前开发分支推上去，然后用几句话告诉用户结果。
- 用户点过头、没有争议的一般修改，验证通过后直接推到 main，不开 PR。涉及重大决策的改动先停在开发分支，等用户定了再合。

## 项目

AI 陪读软件。设计共识在 `docs/`。阅读引擎用 EmbedPDF（PDFium WASM，`src/reading/engine/` 适配层；pdfium.wasm 自托管，`bun run wasm` 从 npm 包拷出）。

设计文档按领域放在 `docs/<domain>/`，索引在 `docs/README.md`。编号全局唯一，新文档取下一个空号。

## 代码组织

- src 下一个文件夹到十几个文件就去看一眼要不要切子域，不是硬阈值：`platform/app` 是宿主接口面，一个文件一件宿主能力，不切。搬家 commit 纯移动（`git mv` 保历史）加改 import，零逻辑改动。
- 分层：platform（`platform/app` 不 import 任何别的目录）→ capability（headless，只被领域调用，绝不反向 import 领域；`budget` 不 import `ai`，因为发送路径要能 import 它）→ 领域（互相可用但目录级依赖图必须无环）→ `ui/components` → 外壳 → 入口。哪个目录归哪层，看 `tests/layering.test.ts` 的 LAYER 表，只有那一份清单；规则也由那个测试强制，任何一层新增的目录都必须登记进去。领域的编排代码放自己的领域目录，不要塞进 capability。两个目录互相 import 就是环，不许往更深一层藏——按"谁不认识谁"重新切，把被依赖的那半提到同级并登记。
- 文献库：每个库（arXiv、GitHub、Hugging Face、S2、OpenAlex、PubMed）一个插件文件在 `src/sources/plugins/`，接口在 `src/sources/plugin.ts`；reading 要查文献库从这里调，不另开目录。见 docs/69。
- `.tsx` 只放渲染和事件绑定。不依赖 React 的逻辑放 `.ts` 并配单测——`.ts` 能测，`.tsx` 基本测不了。形态可移植是附带收益，不是理由。
- 适配触摸和小屏用 utility 变体（`coarse:` / `can-hover:` / 断点），不按操作系统分叉组件。需要分形态时分的是外壳（phone / tablet+desktop），判据是宽度和指针类型，叶子组件共用一套。

## 坑

踩到"实测才知道的意外行为"必须记进 `docs/pitfall/`：一坑一文件（现象/原因/解法），放进对应组的子目录，并加进 `docs/pitfall/README.md` 那一组的列表；编号全局唯一。动任何一块之前先查那份 README 顶部的对照表，按行读它指的那一两组，不通读。

## 工具链

- 包管理器用 bun。

- 编译最多占 8 个核（本机 16 核，用户同时在用）。仓库根的 `.cargo/config.toml` 已设 `jobs = 8`，在仓库和 worktree 里跑的 cargo 都继承；在仓库外调 cargo（`--manifest-path` 从别处指进来）要自己加 `-j 8`。派 agent 编译时写进任务书。

- 跑测试用 `scripts/t.sh`（参数原样转给 `bun test`）：`bun test` 把结论打在最后，绿跑会被截断在结论之前。

- 改完 `plugins/*/ios` 的 Swift 要在 CI 上编一遍：分支推上去后跑 `gh workflow run ios-simulator-smoke.yml --ref <分支>`，等它绿。这台机器没有 Swift 工具链，Mac mini 已于 2026-10 归还，`scripts/ios-swiftcheck.sh` 暂时不能用；租到新 Mac 后按 `docs/platform/560` 重建再恢复。

- 改交互先用 `bun run demo` 在浏览器里用假数据看（场景和三种形态怎么进见 `docs/platform/726`），`/demo-devices.html` 一页并排看手机、iPad、桌面。

- iOS 界面和交互的验收在真机上做：iPad/iPhone 用 USB 插 Linux 并连 Linux 的热点 `rp-dev-hotspot`，装 .dev 包后前端热更新，`scripts/ios-linux/device.sh` 截图和点按，做法见 `docs/platform/560`。起 WDA 时 iPad 会要 Touch ID，提前跟用户说。

- 样式:Tailwind v4(theme + preflight + utilities,拆开 import,layer 顺序在 `src/styles.css` 顶部显式声明,见坑 75),UI 一律用 Tailwind utility class。`styles.css` 只放全局基线。

- 原语用 shadcn/ui（`components.json`，`bunx shadcn@latest add <component>` 写进 `src/ui/components/ui/`）。设计 token 在 `styles.css` 的 `:root` + `@theme inline`，取值映射到现有配色，见 `docs/30`。`@/` 别名指向 `src/`，只给 shadcn 生成的文件用；应用代码一律相对路径 import。按钮尺寸和 44px 触摸目标写在 `ui/button.tsx` 的变体表里，字段的写在 `ui/input.tsx` 的 `fieldClassName` 里，调用点不要各自补 `coarse:`。`add` 生成的文件会 import `lucide-react`（没装）并覆盖手写过的组件，add 完先看 `git status`；手改过的约定由 `tests/ui/components/*-contract.test.ts` 盯着。迁移已完成；再要引一个原语之前先看 `docs/30` 的「没引的」和「最终还剩的手写控件」。

- Radix 浮层（Portal 到 `<body>` 的那些）一律从 `ui/overlay.tsx` 出：`OVERLAY_SAFE` 给安全区（`cn()` 拼进 className，不要拼字符串），children 里放 `<OverlayLayer />` 登记层级。做法和理由见 `docs/30` 的「浮层的规矩」。

## 发布

说「构建」就是补丁号 +1 再发 TestFlight，不用问。版本号在 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 四处，一起改。主次版本号由项目发起人定。构建号是 workflow run number，不用管。
