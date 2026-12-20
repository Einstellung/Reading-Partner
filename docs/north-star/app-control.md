# 言出法随：AI 操控应用基础设施

## 愿景

用户用自然语言（以语音通话为主，后续文字对话可共用）直接操控软件界面与阅读状态：打开指定页面或书、翻到某页或某章、调整阅读视图、从指定页或章起讲、播放中暂停或切幕，界面实时响应且不打断当前对话。

纯阅读器功能单一，用不上语音操控；传统复杂软件靠深层菜单组织，缺少常驻语音伴侣。Lumen 正在从阅读器长成带书架、听书、笔记与记忆的多界面应用，同时已有常驻语音入口，适合把低门槛的「言出法随」做成差异化交互体验。

## 为什么现在不做

需要跨 `desk`、`soul/voice/front`、桌面与手机两套壳的底层基础设施改造，不能靠在业务层零散多挂几个 tool 收口。当前优先推进上架、账号与付费基本盘，基本盘立住后再单开里程碑设计并落地。

## 将来做时已知的事实

### 现状（2026-12-20 盘点）

- 数据读写已有统一入口：`src/desk/` 提供当前上下文，`src/legion/codemode` 负责读，`src/housekeeper/write/` 负责带确认卡的写入与撤销（见 [687](../platform/687-housekeeper：AI 写入与护栏.md)）。
- 界面操控只覆盖顶层跳转：`src/desk/places.ts` 与 `src/soul/places.ts` 的 `go_to` 仅暴露 `today`、`topics`、`settings`（手机端只有 `today`、`settings`，见 `src/ui/components/base/places.ts`），且在书内调 `go_to("settings")` 会先关书（`src/ui/components/base/places.ts:62`），无法在书内直接打开阅读设置浮层。
- 通话挂屏能力是单槽覆盖：`src/soul/voice/live/call-host.ts` 的 `attachToCall` 只有单个 `extra` 槽，后挂覆盖前挂；当前只有 `src/ui/components/audiobook/use-audiobook-controller.ts` 挂了 `start_book_lecture`（`src/reading/audiobook/tool.ts`），且该工具只收 `focus`，不支持指定起讲页码或章节。
- 语音前台工具只发不回：`src/soul/voice/front/cascade.ts` 执行前台工具是 fire-and-forget，返回值不回流给模型；页码越界或书名命中多本时，模型无法感知和纠错。
- 双壳状态分离与音频租约切换：`src/App.tsx` 与 `src/PhoneApp.tsx` 各自维护导航、浮层与阅读器状态，没有统一的界面状态投影与命令注册层；通话（`call`）与听书（`radio`）分持 `src/voice/arbiter.ts` 的 `voiceArbiter` 租约，通话中起讲需要平滑交接。

### 需要的四块基础设施

1. 分层 Surface 与命令注册表：按「全局壳 → 当前页面 → 浮层/听书」分层挂载与自动注销，取代单槽 `attachToCall` 和整表替换的 `registerPlaces`，桌面壳与手机壳各自做薄适配。
2. 实时界面状态投影：每轮向模型注入约百 token 的结构化快照（当前页面、打开的书/当前页/总页数/章节、已开浮层、听书播放状态），让模型知道当前在哪以及能做什么。
3. 分级执行与短反馈回环：低风险高频 UI 动作（翻页、切屏、调字号、播控）零确认立即执行（目标 < 50ms）；会失败或需要消歧的动作允许前台走一次短回环，把结果喂回模型纠错；破坏性、账号或持久化写入动作继续走 `housekeeper/write` 确认护栏，防 ASR 误触；同时打通 `call` 与 `radio` 的音频租约交接（见 [136](../companion/136-混合语音架构.md)、[688](../reading/688-有声阅读.md)）。
4. 无头壳契约测试：把「语句 → tool call → 壳状态迁移」抽成纯 `.ts` 状态机单测，用 `bun test` 覆盖，不靠真机手点回归。

### 一期候选命令面

- `open_screen(screen, tab?)`：切页或打开指定设置页；在书内打开设置走抽屉/浮层，不关书。
- `open_book(query)`：按书名模糊匹配；多命中时回传候选项由模型追问。
- `reader_turn(direction | page | chapter | back)`：翻页、跳页、跳章、回到刚才的位置。
- `reader_view(fontSize?, theme?)`：调整阅读外观。
- `start_book_lecture({ focus?, fromPage?, fromChapter? })`：从指定页或章起讲。
- `control_lecture(play | pause | next_act | prev_act | rate | minimize | close)`：控制听书播放与窗口形态。

### 开工前待定

- 入口范围：语音通话与文字对话共用同一套命令表，还是先只接通话。
- 讲书形态：留在原书页面内边讲边自动翻页，还是切进听书剧场，或两者并存。
- 动作回声：翻页这类一眼可见的动作保持静默执行，还是附带极短语音确认。
