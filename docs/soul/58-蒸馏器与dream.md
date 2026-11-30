# 蒸馏器与 dream

> 2026-09-07 定案。在 [48](./48-记忆：观察与statement.md) 之上加一层，不改它的任何结论。legion 侧在 [55](./55-legion.md)。删除规则在 [50](../platform/50-删除.md)。

---

## 定位

memory 是采集来的数据的再加工中心，legion 是 agent 的调度中心。蒸馏器由此成为 memory 的一等公民：原料进、observation 出，提取到哪写在盘上。

今天三个蒸馏器各长各的。

| 蒸馏器 | 游标 | 触发 |
|---|---|---|
| `distillThread` / `distillMarks` | `observations/meta.json`：`distilledMessageKeys`（已读消息 key，见「消息游标」）和 `distilledMessages`（条数）按 threadId、`distilledMarks` 按 bookId、节流戳 `lastDistilledAt` 和 `lastAnnotationDistillAt` 按 topicId | `arrears.ts` 从盘上算欠账，`startDistillSweeps` 每 10 分钟扫一次（手机只在前台扫），另加挂断、启动、回前台、切书 |
| `distillRetell` | 自己在 `retell.ts` 里挑游标 | `useRetell.ts` 里视图卸载 |
| profile guess、dream | 各自的状态文件 | 各自的闸 |

未覆盖的源：`threads-info-<date>.json`（语音和文字伙伴的对话）、排练转写、讲稿对话。

## 契约三件

### 源登记表

一个领域登记一种原料：kind 名、怎么枚举单元（哪几个文件算一个单元）、怎么读单元里水位之后的新内容、跑哪个 pass、水位到末尾之后这个单元怎么处置（删 / 截到尾部 / 降冷层）。

memory 不 import 领域，领域在启动时登记。方向和今天 retell 把材料全部当入参传进来一致。

第一版要登记的六种：

| kind | 单元 | 水位 | 到末尾之后 |
|---|---|---|---|
| 阅读对话 | 一条线程（无页的旁支折进父线程，`arrears.ts` 的单元规则不变） | `distilledMessages[threadId]` | 不回收，UI 随时重开这场对话 |
| 划线 | 一本书的全部标记 | `distilledMarks[bookId]` | 不回收，阅读器常驻读 |
| 复述 | 一条复述线程 | `distilledMessages[threadId]` | 不回收 |
| 资讯对话 | 一天的 `threads-info-<date>.json` | 新开 | 删或并成月文件，见待定 |
| 排练转写 | 一次过一份转写 | 新开 | 降冷层 |
| 讲稿对话 | 一条讲稿线程 | 新开 | 不回收 |

2026-09-13 落地。游标不新开：排练转写和讲稿对话都按 `distilledMessages` 记，键分别
是这一过的 run id（UUID）和讲稿线程 id，两者在全盘唯一，够用。一次过的转写按页拼成
读者自己说的那几条消息，所以它也是一个对话单元。

登记的六种和登记它们的文件：

| kind | 登记处 |
|---|---|
| `reading-thread` `annotations` `retell-thread` `talk-thread` `rehearsal-run` | `src/reading/distill/source.ts` |
| `info-thread` | `src/info/briefer/distill-source.ts` |
| `conversation`（门口） | `src/soul/door.ts`，还没接进 `bootDomains` |

`DistillSource.cursor` 是 `"distilledMessages" | "distilledMarks"`，单元按它分成对话和
划线两种形状。扫描一侧不再自己走书架：`memory/live` 的 `collectArrears` 只问登记表，
job 只剩一种，跑哪个 pass 由单元自己说（划线走标记 pass，带 `retell` 的走复述 pass）。

落点：源登记表 `sources.ts` 和跨源合并 `collect.ts` 落在 `memory/distill/`；`arrears.ts`、游标读写、运行器（`memory/live/sweeps.ts`）、`distill.ts`、`retell.ts` 仍留在 `observations/` 和 `live/` 原地，没有搬。

### 水位账本

一个 API 回答两件事：单元 X 提取到哪了，它出过哪几条 observation。

水位由程序推，只在一次 pass 成功之后推到喂给模型那一段的末尾，与这趟出了几条 observation 无关，出零条也推。已蒸馏 = 有一次成功的 pass 消费过这一段。单调、可判定、没有半截状态。

水位按单元，不按 topic。`lastDistilledAt` 和 `lastAnnotationDistillAt` 那两个按 topicId 的戳是节流，不是水位，两件事不混。

存储不迁移。`observations/meta.json` 的游标表就是水位那一半；溯源新开一个追加文件，一次 pass 一行：kind、单元、区间、产出的 observation id、时间。形状稳下来再谈合并。

#### 消息游标

对话单元的水位是已读消息的 key 列表 `distilledMessageKeys[threadId]`：消息 id，没有 id 的用 `ts:role`，按线程顺序。一条消息读没读过逐条判断，不看位置，因为线程按消息合并（docs/59 §5）后对端的消息按 ts 可以插进已读的那段中间（坑 480）。pass 成功后把这趟喂进去的每条消息的 key 写进去，复述只记有字的那几条。

`distilledMessages[threadId]` 仍是条数，新代码照写，等于列表长度，给还没升级的设备用。读的规则：列表在且长度等于条数，只看列表；没有列表，或长度对不上（老设备跑过 pass，它写 meta.json 会抹掉列表，坑 481），条数按老意思读成当前顺序的前 N 条，叠在列表上。扫欠账时把这样读出来的结果写回成列表和条数（`resolveCursors`），老条数只解释一次；老设备再写一次，就再解释一次。两台设备同步时两个映射都是「取小」：条数取小，列表取短的，等长按内容，两边选中同一侧，仍是一对（`merge/cursors.ts`）。

账本有三个读者：gc 问一个单元能不能回收；stub 问哪几条观察覆盖了被删的区间；诊断问某条观察是哪一趟 pass 从哪一段里出来的。

### pass 运行器

算欠账、过门槛、跑 pass、成了推水位、不成留在原地。门槛沿用 `arrears.ts` 的常数：`SWEEP_INTERVAL_MS` 和 `MIN_DISTILL_GAP_MS` 各 10 分钟（一次读书大约半小时，扫描要在读者还在 app 里时赶上），`MIN_NEW_MARKS` 5、`MIN_NEW_MESSAGES` 1。

运行器是一种 legion run kind：脱手，同一个 run 谁的 runner 先看到 `pending` 谁跑（见 55），失败落进 legion 的 ledger（失败事件已带 `errorName` / `errorMessage`）。今天那个 10 分钟扫描器变成 legion/schedule 上的一条。

失败不打扰读者这条纪律不变：一条 warn、一条 `distill-failed` 事件、水位留在原地等下次重做，不弹任何 UI。

## dream 在使用中跑

记忆的事在读者用 app 的过程中做掉，不等夜里，也不指定设备：

1. 蒸馏欠账由使用中的扫描付清（上一节），每 10 分钟一次，加挂断、启动、回前台、切书。
2. observation 归并成 statement（`memory/dream`），由 `src/presence/round.ts` 的 memory round 在用户正在用的那台设备上触发：未被引用的观察里没有哪台设备的 dream 读过的够 5 条、app 在前台、没有回合在跑、离上次尝试至少 10 分钟；本机本地日期当天失败满 3 次就不再尝试，第二天恢复。触发和跨设备的做法见 [48](./48-记忆：观察与statement.md)。
3. 回收由 housekeeper 做，启动后一次，之后每小时一次。

`memory-section` 每轮往上下文里注入未被 statement 覆盖的观察（`dropCoveredObservations`），dream 还没读到的观察当轮就用得上。

dream 按同一份契约也是蒸馏器：源是 observation，产出是 statement。它的源永不参与回收，账本对它只是可观测。

## 回收：memory/gc

回收的整体做法在 [80](../platform/80-回收：retention、garbage marker 与 housekeeper.md)：palace 行写 retention，garbage marker 判，housekeeper 在使用中执行、管同步安全删除和请求预算。memory 这一份是 memory 登记的一个 garbage marker，等溯源账本有了再写。

它的判据：一个单元可回收，当且仅当水位到末尾、pass 成功、宽限期过了。纯程序，逐行问账本的水位、那趟 pass 的成败和时间，加一个时钟，不读原文不调模型。动作由源登记表那一行给：删；截到尾部（`info-feedback.jsonl` 留 `FEEDBACK_TAIL` 那 30 行）；降到不同步的本地冷层。

走 `records` / `lines` 合并的文件，另一条同步安全的路是加一行墓碑，就是 `deleted-observations.jsonl` 的形状。代价按请求算不按字节，"合并成更少的文件"优先于"删掉更多的文件"；脏比例不到阈值就这一趟不标，判据形状取自 Kafka 的 `min.cleanable.dirty.ratio`。

可解释：删掉一个单元要留一条 stub，由代码写出被删的区间和覆盖它的 observation id。

要"先进回收站再真删"的时候照抄 `sync-trash.jsonl` 的形状和它那 30 天常数，不另发明一套。

永久豁免（palace 上 retention 为 `never`，守卫测试盯着）：`observations/`、`statements.json`、`user-profile.md`（48 的"关于人的留下"）、`saved-articles.json` 和 `article-bodies/`（读者自己收的）、各类墓碑文件。

## 边界

memory 的 marker 只标已蒸馏的原料。分层上 memory 不认识 info 和 reading 的文件模式，规则由源登记表附带。其余回收是各领域自己的 marker 或 palace 行上的通用规则，都由 housekeeper 执行，见 80。

## 候选

无限增长且蒸馏或发布之后无人再读的五类。

| 类别 | 增长形状 | 现在谁读 | 同步 | 动作 |
|---|---|---|---|---|
| `events-<topicId>.jsonl` | 逐页逐次追加，永不轮转 | 无 | 否 | 轮转或直删，platform/app 的 housekeeping |
| `threads-info-<date>.json` | 一天一份，实测 25+ 份 | UI 重开对话；蒸馏不读 | 是 | 登记为源，蒸馏后按规则回收 |
| `info-feedback.jsonl` | 追加，永不轮转 | 只读尾 30 行 | 是 | 登记为源，规则是截到 `FEEDBACK_TAIL` |
| `memory-usage-<deviceId>.jsonl` | 一设备一文件，追加 | 无（48：第一版只记不用） | 是 | 等它的消费者出现再定，memory 自己的 housekeeping |
| info 日切三件套 | 一天一份，`info-articles-<date>.json` 实测 4MB+/天 | 发布后无 | 否 | 已做：`info-daily-files` marker（[80](../platform/80-回收：retention、garbage marker 与 housekeeper.md)） |

`threads-info-<date>.json` 同时是私密度最高和唯一还没被蒸馏的一类，所以它是第一个登记进来的新源。

## 外部实现

只有 Claude Code 和 OpenClaw 把回收当一等功能做，Gemini CLI 2026 年才把 30 天默认打开，Codex CLI、Cursor、Aider、Cline、OpenHands、opencode 要么不回收要么只有手动删除。共识形状是四条：终态之后按年龄 TTL，默认 30 天；少量 keep-last-N 兜底；扫描在启动时跑一次不设常驻定时器；硬删无墓碑。没有任何一家用"已被蒸馏"当判据——Claude Code 离得最近，但它的动作是反的，保护蒸馏产物不被删，而不是拿蒸馏完成度去授权删原文。我们要自己解决的三件别人没有：双副本删除不能复活（对口文献只有 CRDT 墓碑和 IMAP QRESYNC）、代价按 API 请求计价、删除可解释。

## 待定

- 读者会不会回看 `threads-info-<date>.json` 的历史。会，就不是删而是并成月文件。
- 删原料还是留一份本地不同步的冷层。倾向冷层：花的是磁盘不是请求，而且蒸馏器会变好，今天抽不出来的东西将来重读还能抽。
- 语音原始音频是否只留在录制的那台设备上。是的话它的删除退化成单副本问题，同步安全那一整块都省掉。
- 账本一行存什么。
- dream 的目录将来要不要把白天那个运行器也收进去。
- 从未被任何 statement 引用的观察退出候选池的 K。48 的开放点，此处不动。
