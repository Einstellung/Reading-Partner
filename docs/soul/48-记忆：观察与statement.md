# 记忆：观察与 statement

> 2026-09-05 定案。取代原先画像的 guess/declared 两段。外部证据底账在 [记忆与画像调研](../research/记忆与画像调研.md)，dream 的先例调研在 [dream调研](../research/dream调研.md)，现在跑着的这套 memory 在 [02](./02-AI核心与memory设计.md) 第二部分。

---

## 两个仓

情景仓存"某天发生了什么"，知识仓存"这个读者是什么样"。

| 概念 | 是什么 | 谁写 | 谁读 |
|---|---|---|---|
| 划线、消息 | 原始证据 | 读者、AI 对话 | 观察通过锚点引用 |
| 观察（情景仓） | 某天发生了什么，带日期和锚点。从不改写，更正是新记录 | 白天的蒸馏器 | dream；聊天按需追溯 |
| statement（知识仓） | 这个读者是什么样，不带日期，指回观察。不改写，新的取代旧的 | dream，以及读者自己 | 聊天、拷问、info 分拣、写入时的 relation 判定 |
| 使用日志 | 哪条记录被谁在什么时候取出来用过，append-only | 检索代码 | dream 选回放、排序 |
| 模型调用日志 | 每次模型调用花了多少：provider、model、token、谁调的、关于哪本书/哪个 topic，append-only | 发送路径 | 还没有人读 |

2026-09-13：

- 使用日志开始写了。一轮一条 `logUsage`，id 是这一轮真正印进 prompt 的 statement 和观察（三块都算：profile、悬项、检索快照里留下来的条目）。写在梁裁完之后，拿最终那一趟的结果，不是每试一趟写一次；被拒的轮次不写，它没送出去。
- 模型调用日志接进发送路径，`model-calls-<device>.jsonl`，一次调用一行（工具循环里一轮算一次），成败都写。它和使用日志是两份文件：使用日志的一行是一条 statement 或观察的 id，dream 拿它算激活度，混进调用记录就没法读了。
- 模型调用日志不同步，只留在本机，满 1 MB 从头截。没有任何东西收集它，同步就是每台设备一个只涨不收的文件；一台机器花了多少是这台机器的事。

statement 三种 kind：

- `profile`：讲法（要完整推导不要图、术语第一次出现要展开）。
- `known`：懂或不懂的一个东西，一条一句（「熟悉强化学习」「不熟悉符号回归」）。2026-10-21 从 profile 分出来（[91](../info/91-专题调研.md)「读者懂什么」），写简报时按它决定哪个术语要在句子里解释。
- `concern`：他现在盯着的一件事，多带新鲜度和 lapse。

字段：`kind`、`text`、`evidence[]`、`contradictedBy[]`、`established`、`lastSupported`、`supersededBy`、`author`；concern 另加预期复现间隔和 `lapsed`。除 `text` 外全部由代码从锚点和日期算，不经模型。

观察全部存在一个目录 `observations/` 里：一条观察一个 `m-<16hex>.md`，一份 `index.md`、一份 `meta.json`、一份 `deleted-observations.jsonl`。id 本来就全局唯一，topic 是 frontmatter 上的一个字段（写入时从会话的 topicId 填），不是目录。index 的每行带 topic，按 topic 取索引就不用把每个文件都打开；发给模型的那份投影里不印 topic。`meta.json` 的 `lastDistilledAt` 和 `lastAnnotationDistillAt` 按 topicId 键，蒸馏节流仍然按 topic；`distilledMessages` 和 `distilledMarks` 的键本来就是 threadId 和 bookId，全局一份。

老布局（一个 topic 一个 `memory-<topicId>/`）和 8 位 id 只存在于 0.12 之前。0.12 到 0.14 期间有一套搬运：全屏蒙层、设置页那张卡、dream 停手、同名冲突另存 `m-<id>.conflict-<digest>.md`（坑 236）。2026-09-20 在 0.20.x 把它整套删了：代码里只剩平铺布局和 16 位 id，没有兼容路径，也没有回头路。

statement 目录 `src/memory/statements/`，合并策略 `records`。"profile"这个词的旧用法（`loadProfile`、`readerProfileSection`、`user-profile.md`）按下文的作废清单删函数、留文件，名字空出来给新的。

## 边

四种，全是盘上的事实，没有一种是相似度：

- 观察 → 划线 / 消息：锚点，已有。
- 观察 → 观察：正文里提到 id，已有 285 处提及、278 个不同的源-目标对，全部可解析，今天没有代码读它。
- statement → 观察：`evidence` 和 `contradictedBy`，新增。
- statement → statement：`supersededBy`，新增。

"边的类型不做枚举"只对观察→观察的正文提及成立——45% 的提及抗单标签分类，因为它们本来就不是边。statement 上这三种边有类型，各有各的消费者。

"前台"不存，算出来：一条观察被活着的 statement 引用为 evidence，就退出默认上下文，盘上不动。

## 写入侧

观察正文不可变。要改一条观察的意思是写一条新的，旧的留着。锚点只追加，不重写。

蒸馏器写观察的工具上加一个必填参数 relation，四选一。目标一律用索引行的整数下标，代码校验，解析不了就拒绝写入交回重写。

| relation | 效果 |
|---|---|
| `new` | 新建观察 |
| `same-as <观察>` | 同一件事又发生一次。往那条观察追加锚点，`updated` 刷新为新证据的日期，正文不动，不新建 |
| `predicted-by <statement>` | 照常新建观察，并立刻作为 evidence 挂到那条 statement 上，刷新它的 `lastSupported`。这条观察生下来就是退出前台的，因为已被引用 |
| `contradicts <statement>` | 新建观察，并在那条 statement 上追加 `contradictedBy`。statement 文本不改 |

下一节的三档（一致 / 无关 / 冲突）对应 `predicted-by` / `new` / `contradicts`；`same-as` 是对观察而不是对 statement 的。

判断和起草在蒸馏器同一次调用里，不加第二次调用。判在写入时而不是攒到夜里：不管改动是否必要都写，是干扰更多、容量更低的那种写法，而"合并同类项"这一类夜间整理任务根本不该产生。白天只做一跳能确定的，需要跨多条归纳的留给 dream。

落盘前一道 id 校验闸：正文里提到的 id 逐个解析，解析不了就拒绝这次写入并把错误交回模型重写。没有这道闸，一个不存在的 id 写进正文就永远悬空。

闸有两个前提。一是锚点渲染的 bug 修好之后才能开——诊断过的 74 条悬空消息锚点里 71 条是程序打印了父线程 id，只有 4% 是模型抄错和编造，闸提前上线会成批拒绝合法蒸馏。二是只校验本次调用交上来的锚点，不校验整条记录的锚点全集：`store.update` 在 patch 不带 anchors 时保留旧的，校验全集会让改写历史观察的模型无过被拒。

## 惊奇是一条边

惊奇不是一种记录，是观察 —contradicts→ statement。它只能相对预期存在，而预期就是 statement。

三档是硬要求，不能压成两档。两档下"反驳这条 statement"和"与它无关"在相似度上不可分，跨主题 recall@3 的 0.125 就是这个不可分的样子。文献同向：与预期一致的和与预期冲突的都比无关的记得牢，是 U 形不是单调，所有两档设计得出的是相反的单调结论。

一次冲突不改 statement，只多一条 `contradictedBy`。第二次冲突把"不一致"这件事本身写成新 statement，原来那句降权或被取代。

带 contradicts 边的观察免于"没挂上就退出"。

读者自己的惊奇（同一个问题连问三遍）只能当观察内容，进不了边——那是他对材料意外，不是材料对 statement 意外。

## concern

一条 concern 是"现在要替我盯着的一件事"，不是"你是谁"。作者是读者，时态是当下。

判据是跨渠道跨时间的反复：同一件事在划线里出现一次、在读过的文章里出现一次、在对话里被追问一次，才算一条。单次出现的留在观察里。

三档证据决定怎么成立：他亲口说的当场成立；跨渠道复现的先记暂定、只弱影响排序，写下来之后新到的行为里再复现一次才转正；只出现过一次的不写。确认走行为不走弹窗，读者一个问题都不用回答。

衰减的对象是证据不是记录：新鲜度 = 距最近一次支撑证据多久，每来一条新证据就刷新。衰减和转正因此是同一个机制，不需要单独的确认步骤。

不用统一半衰期。每条 concern 带自己的预期复现间隔，从它实际复现过的历史推出来。一个月里每周复现的静默两周有意义，本来一月一次的静默两周不说明什么。

过期只标 `lapsed` 不删除。复发本身是信号，而且 lapsed 是一次编辑不是一次移除，同步不用墓碑。

读者亲口说的不自动下场：有死线按死线，没死线一直留着，只是排序权重随时间衰减，靠他自己撤。蒸出来的靠复现续命。

`author` 决定谁能改：dream 可以往读者写的 concern 上挂新证据、刷新新鲜度，不许改措辞、不许提前判它下场。

## 读者自己写

聊天里挂一个写 statement 的工具，是 `update_profile` 的归处。读者说了关于自己的话（"以后别画图"、"我懂了"、"我最近在盯 X"）模型就调它：写一条 statement，`author` 记读者，`kind` 由模型在 profile、known 和 concern 之间选，evidence 是那条消息的 id。问「X 是什么」是提问，不是他对自己的陈述：答完不写 statement，真卡住了记 stuck-point 观察；问句式和带页码的否定 known 工具直接拒收（`memory/statements/polarity.ts`）。说「这个我清楚」写「清楚 X」。当场复述出来的正向 known 必须带 `unverified` 或 `boundary`；它提到的术语正好是某条还站着的「不知道 X」时，新条自动 supersede 那条。存量的矛盾对由 memory round 在 dream 之前修（`memory/statements/repair.ts`），只在真有矛盾时写盘。推翻旧的用同一个工具带目标下标，新条 supersede 旧条，旧条不删。

这个工具随 soul 挂在每张桌上，门口对话也有（`soul/self.ts`）。

`ObservationPanel` 里加一份只读的 statement 列表，读者能看到 AI 认为他是什么样、每条指回哪些证据。改和删走对话，不加按钮。

首次启动的引导改成收集第一批 concern（今天那条是让 AI 起草第一份画像）。

迁移就是一屏：列出现有的 19 行 declared 和 4 条 guess，他勾还成立的，勾中的直接变成 statement，作者记成他。没勾中的直接丢，不写成观察——"看了一眼没勾"信号太弱又没有日期。磁盘上一个字节都不删，`user-profile.md`、guess 的时间戳文件、遗留的 `info-profile.md` 原样躺着，代码停止读它们。

## 消费侧

聊天提示词里记忆那一段固定三块，顺序固定：

1. profile 整组，后面接 known；读者自己说的在前，dream 的在后。
2. 这本书悬着的事。
3. 检索来的观察，摘要行带 id，正文留在 `observation_read` 后面。

讲法类（profile）常驻：它由"正在讲解"这个动作触发，和内容没有词面联系，检索不出来，只能常驻；天然少，长了由 dream 合并。known 将来靠检索进来，会话开头以书名、章节、reading-position 做一次线索检索取第一批，之后按轮续，不够模型自己再要；检索没做之前 known 整组跟在 profile 后面印。info 侧的读者段（`memory/statements/section.ts`）profile、known、concern 各一块。

concern 不进聊天段，消费者是 info 分拣和 dream。

悬项是程序判的，不等 dream（`memory/observations/open-stuck.ts`），拷问的出题池就是这个集合。卡点只在读者自己的话上收口：一条更晚的 understood-concept 或 can-explain 在 `resolves` 里点名它，mastery 是 `reader-recalled-one-relation`（独立、正确地用自己的话复述，没验的写进 `unverified`）或 `verified-transfer`（用到新情形上），并引用读者说的那一行。AI 讲了一遍、他只说「懂了」、引不出读者的行，工具都拒收 `resolves`。收口是新增一个观察指回去，卡点文件不改，同步不多一个版本。正文里提及卡点 id 只在 `verified-transfer` 时算收口。之后又糊涂了，更晚的 stuck-point 提及原卡点或收口观察就重新打开。

「已抓住……迁移尚待验证」是进展，写成 understood-concept 加 `unverified`，这种摘要的新 stuck-point 工具拒收；存量里摘要已记读者抓住、只剩验证或迁移的卡点，读时当已覆盖，不改文件。resolved 的卡点还读作开着，AI 会把他已经懂的再讲一遍，这是最容易被读者看见的失败。

## dream

dream 包含主动检索、记忆更新和 statement，在读者用 app 的过程中跑，不定时点、不指定设备。每台设备都跑 `src/presence/round.ts` 的 memory round（启动、每五分钟、回前台各问一次）。app 在前台、本次启动或回前台后的第一个同步 pass 已拉完（出错也算拉过）、没有回合在跑时，问一次欠不欠：没被任何 standing statement 引用的观察里，没有哪台设备的 dream 读过的达到 5 条，且离本机上次尝试至少 10 分钟（`dream/schedule.ts`）；被拦在同步或回合上时每分钟再看一次。不设每日运行上限，但失败有上限：本机本地日期当天 outcome 为 failed 的尝试满 3 次（`DREAM_MAX_FAILURES_PER_DAY`）就不再试，第二天恢复；计数存在 `dream-state.json`（`failureDay` + `failuresToday`），重启不清零，成功（merged、no-change）清零。失败原因（模型调用抛的错误名和消息，或回复解析失败的哪一步，消息截 500 字符）写进 `dream-run` 事件的 `errorName` / `errorMessage` 和 `dream-state.json` 的 `lastError`。每次仍读全部未被引用的观察和全部 standing statement。模型回答之后，设备写自己的 `dream-runs/<deviceId>.json`（同步、一设备一文件、单写者），记这次读过的观察 id；各设备的并集就是「读过」，读者从 iPad 换到手机，手机不会把 iPad 读过的再跑一遍。失败的那次不写，过了间隔照样重来；iOS 退后台把请求掐断也是失败。statement 只在模型回答之后写，每条一次整文件原子写，不会写半截。`dream-state.json` 是本机的水位线（上次跑完的输入哈希）、上次尝试时刻、上次失败原因和当天失败计数，不同步。

两台设备同时在用、都在拉到对方结果之前各跑一次时，两份都留下：`statements.json` 按 id 合并记录，两边新写的条目 id 不同，并集都保留，结论重复一份；两边 supersede 同一条时，合并后只留一个 `supersededBy`，另一边的替代照样 standing。代价是多一次模型调用和一组重复结论，下一次 dream 按「两条 standing 说同一件事就合成一条」收掉。不加锁。

顺序有依赖：修复整理 → 蒸馏欠账 → 主动检索与连接 → statement 更新。

不加全局衰减：突触缩小是按比例的，乘性缩放保序，对 top-k 毫无影响。

每次三问：

- 回放哪些。候选 = 上次之后新写或改过的 + 白天被取用过的（使用日志）+ 悬着的。correction 优先，reading-position 不算。优先级是 gain × need：gain 是预测误差幅度，correction 天生是有符号的预测误差；need 是近期被用到的概率，使用日志给。出现次数不是重要性。
- 写什么。读者亲口说的当场成立；蒸出来的至少两条独立证据；单次不写。dream 写 profile 和 known，不写 concern；known 的证据只能是 understood-concept 和 stuck-point 观察（`dream/proposals.ts` 校验）。dream 自己写过的 profile 里讲懂不懂的，supersede 时带 `kind: known` 挪进 known；读者写的不动。
- 谁退出。被引用为证据的观察退出前台。规则漏洞是单次且从未被引用的永远退不出，补一条"考虑过 K 次都没挂上 → unattached 退出，检索仍然可达"，K 待数据。

pass 只做追加和刷新，不做整组替换。哪条下场由有效期决定，不由这一轮没被重新提起决定。140 条 / 10 万字全量重读在这个量级不贵，不设窗口——照抄先例的窗口常数，结果就是"每主题 12 行导致 74% 的记录不可见"。

dream 只能读同步范围内的东西：跑它的设备未必是阅读发生的那台，别的设备的本地状态它看不见。concern 落后阅读最多一趟同步，这个延迟要认。

supersede 一次可以指多条：两条 statement 说同一件事就合成一条，证据取并集，每条目标各自受 `author` 规则约束。

第一版只做"观察出 statement、观察退出前台"。检索不动。

## 使用回路

一条观察从写下到现在只有日期在变；被取出来用过没有、用了有没有帮上忙，盘上一个字都没有。

补的是 append-only 使用日志（id、时间、查询、读者事后有没有否掉），不是记录上的计数器。两个理由：被需要的几率对使用频率是 log-log 线性、对距上次使用是幂律，朴素计数会把词面检索本来就打得中的那批记录复利地推到前台；每次读都写回记录文件必然制造三方冲突。

第一版只记不用。

## 多设备

- statement 存成带 id 的 JSON 数组不是 JSONL：JSONL 的身份是整行，而 statement 会被刷新，改一行会被当成两条留下。进同步范围，合并策略 `records`，加进 `RECORD_FILES` 一行。
- dream 只在 PC 上写。iPad 那一侧只写读者自己说的。
- 使用日志按设备分文件，各写各的，读取取并集。
- 删一本书不碰 statement。观察按 bookId 挑着删，被引用为证据的那些跳过，见 [50](../platform/50-删除.md)。

## 检索：待数据，先不做

274 道锚点题量过一次：整体 recall@3 0.777、消息档 0.924、划线档 0.729、跨主题 0.125。八个调参变体全部落在噪声里或倒退，词面打分器已在局部最优附近。先修数据缺陷（补回被工具 XML 困住的锚点，基线 0.777 → 0.788，比所有变体的差都大），再谈换检索器。

statement 层的检索用同一套方法在 statement 上重新量，量出不行再走 [记忆与画像调研](../research/记忆与画像调研.md) 那条语义路线。索引 statement 时把它的证据观察里的词并进索引（代码做），覆盖读者自己会怎么说。

作用域撤掉。topic 会改，它只是归档便利，不是检索键。原来的 `observationScope` 判据是"不是这本书"而不是"是另一本书"，印出来的标签 45% 的时候是假的，而且印在 prompt 里；现在讲课那一段只留"是不是这本书"（决定印正文还是只印索引行）和"在不在当前章"（只排序不过滤），标签不印。

三个入口，都不需要 topic：当下工作记忆的内容（最近几轮、光标下的文字、书名章节）、稳定锚点走边、使用日志给的激活度。相似度只在入口出现一次。

管线六步：

1. 造线索。程序做：词（从消息、划线段、章节标题抽）+ 结构（bookId、页码、threadId、日期）。
2. 三个入口并行出候选。词面走 BM25，跑在 statement 上（索引含证据观察的词）和观察上，带绝对分数阈值，低于阈值就是"没有"。锚点取本书当前页前后若干页锚定的观察、本线程锚定的观察、日期邻近的观察。悬项是过滤不是搜索。
3. 沿边扩一到两跳。观察 → 它支撑的 statement → 同一条 statement 的其他证据观察；正文提及只走一跳。限跳数和边的类型，不限条数。
4. 排序。入口分 + 激活度（使用日志，ACT-R 基线激活）+ statement 的 `lastSupported` + 悬项和带 contradicts 边的加成。不设 k。
5. 装进上下文。statement 整行；观察给摘要行加 id，正文留在工具后面；每条带一句程序算出来的"为什么在这"（页码命中 / 词面命中 / 悬项）。装多少由预算阶梯定，不够模型再要。
6. 记日志。展示了哪些、模型引用了哪些 id、读者随后有没有顶回来。

三个时刻走同一条管线：会话开始（线索是书、reading-position、章节标题、悬项）、每轮消息之前（线索是消息、划线段、页码、线程）、模型主动带查询对象来要。

开放问题三个：

- 词面不匹配。跨语言那档 recall 0.125。三条路按代价排：索引侧并入证据观察的词、模型改写查询、本地小 embedding；先量第一条。
- BM25 的绝对阈值要在锚点题集上标定，statement 有了之后再标一次。
- 多跳的噪声界。跳数和边类型现在是猜的，看日志里扩出来的哪些从来没被用过。

## 三层的结论

- 事件线不变。还在 `platform/app`，不搬进 memory。
- 区间不做。存区间的唯一论据是"锚点需要一个比事件耐久的目标"，消息有了自己的 id 之后这个前提没了。会话是一个函数：要"这次坐下来发生了什么"就拿事件时间戳现算窗口，要"上周这本书上聊过什么"就按时间范围过滤。现算的永远解析得出来，存下来的会随事件被改被删而悬空。
- 观察图不变，它就是情景仓。其上新加 statement 层，只往下指。

每一层只往下指、下面那层不需要知道上面有谁——这条性质是能继续加层的唯一前提。破坏它的是某层往上指或两层互指。

有效期不落在观察上。观察是事实、从不改写（更正是新记录），没有 `valid_from` / `valid_until`；判断的有效期全在 statement：`established`、`lastSupported`、`supersededBy`、concern 的 `lapsed`。

## 已否掉的

- 按天分文件。两台设备各写各的当天文件，每天必冲突且整份停副本。一条一个文件才能每条独立三向合并、冲突只停那一条。
- 边单独存。正文是耐久的那份拷贝，索引是它上面的投影；单独的 edges 文件未注册就是 opaque，一侧的边会停进没有代码看得见的副本。
- 换存储引擎。实测的缺陷没有一条出在引擎上。
- 作用域当检索键。
- 向量库。判据是能举出一个"读者确实想要、但 id、引用边、全文三路都召不回"的真实 query，举不出来就不上。跨主题那 0.125 是词面打分器的上限，先修数据和换靶子。
- 全局夜间衰减。
- 破坏性更新。脑改写记忆是因为没有便宜的第二份存储，三方合并的 markdown 有。更新要同时留住旧的、新的、和"不一致"这件事本身，mismatch 是 correction 的一等内容，不只是一条指向旧记录的边。
- guess / declared 两段式画像。guess 在阅读侧没有消费者，每轮花预算塞进去再叫模型别当回事；declared 是 blob 不是记录集，整份同意一千字不等于逐条作者身份，带不了日期、没法过期、没法被单条推翻。

## 作废清单

2026-09-13 执行完毕：删的全删了，换指向的全换了。`user-profile.md`、`info-profile.md`、`profile-guess.json` 一个字节没动，palace 里三行都标成 orphan 留在同步范围内。0.13 那张把旧行勾成 statement 的迁移卡（`ProfileLinesCard`）跟着 `splitProfile` 一起删掉。

删：两个来源标记、`splitProfile` 及其 ok/bad、`GuessRefusal`、重读再拼那套、`ProfileGuess` 与它的行格式与 parse/render、`normalizeGuesses`、五个尺寸常量、四个 build 函数、`runProfileGuessPass`、`GUESS_TOPIC_LINES`、`formatTopicEvidence`、两个事件类型、`PROFILE_SKELETON_GUIDANCE`、`readerProfileSection` 里的免责声明段、`formatProfile`。

留着不动：`feedback.ts` 和注意力日志（消费者变，数据和读取不变）、卡片加 Apply 的交互、扫描骨架、子 agent 运行器。

换指向：`update_profile` → 写 statement 的工具，挂阅读侧；`pipeline.ts` 里 screen 和 triage 的 `loadProfile()` → 读 statement；`readerProfileSection` → statement 段；预算阶梯那一档改名；`isGuessDue` 和状态文件的形状留作 dream 的闸，去掉"记忆戳动过"那个条件。

## 地基四件

已落地（`src/memory/statements/`、`src/memory/observations/tools.ts` 的三种 relation、`src/memory/usage/`）。检索入口等量过再定。

1. statement 存储、字段、`records` 合并。
2. statement → 观察的边与反向索引，扩 `links.ts`。
3. 写入时的 relation。`same-as`（追加锚点不新建）、`predicted-by`、`contradicts` 三种都落边；边上的后续动作（第二次冲突写新 statement、降权）留给 dream。
4. append-only 使用日志，只记不用。
