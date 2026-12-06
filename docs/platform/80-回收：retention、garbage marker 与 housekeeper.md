# 回收：retention、garbage marker 与 housekeeper

2026-09-27 定。回收拆成三件：palace 每行写 retention，garbage marker 判哪些该走，housekeeper 在使用中执行。读者手动删除（[50](./50-删除.md) 的墓碑、立即生效）不归这里，两边只共用 platform/sync 的同步安全删除。

## retention

palace 行上的 `retention` 字段（`src/palace/kinds.ts`），取代原来只登记不动作的 `gc`。七种：

| rule | 意思 | 谁执行 |
|---|---|---|
| `never` | 不回收 | 无 |
| `age` | 超过 N 天删；从 mtime 算或从文件名里的日期算（行的 id 是 `date` 才能用后者） | housekeeper 自带的通用 marker |
| `keep-last` | 同目录按 mtime 或文件名排序，留最新 N 个 | 通用 marker |
| `tail` | 只留最后 N 行 | 通用 marker |
| `with-parent` | 随父对象的删除流程走，行上写父 kind 和那段代码（文件 + 函数名） | 那段代码，立即执行 |
| `inline` | 已有的即时流程把它限住了，行上写那段代码 | 那段代码 |
| `marker` | 由某个领域登记的 garbage marker 判，行上写 marker 名 | 那个 marker |

守卫测试（`tests/housekeeper/retention-guard.test.ts`）：每个不是 `never` 的行，要么是通用规则，要么点名的 marker 已登记，要么点名的文件里真有那个函数。还没写 marker 的行列在测试里的待办名单上，名单只许变短。

## garbage marker

纯函数：通过注入的只读 io 看盘、看时钟，交出一串 `{ path, action, reason }`，`action` 是 `delete`、`truncate-tail`、`demote-local` 之一。它不碰盘。标记不落盘，每趟重算；宽限期从盘上已有的时间戳算，不另存。

领域在启动时 `registerGarbageMarker` 登记自己的 marker（`bootDomains`，和 `registerDistillSource` 一个做法）。housekeeper 只执行一个 marker 对自己名下那些行的标记：标记的路径解析到的行，retention 必须点名这个 marker（通用规则的行归通用 marker），否则拒绝并记日志。`never`、`inline`、`with-parent` 的行和 palace 不认识的路径一律拒绝。

[58](../soul/58-蒸馏器与dream.md) 的 memory/gc 将来就是 memory 登记的一个 marker，判据是蒸馏水位加溯源账本；账本还没有，这个 marker 先不写。

## housekeeper

`src/housekeeper/`，capability 层，只 import platform 和 palace。

housekeeper 管宫里的东西：本文是何时扔，AI 怎么改数据（副本、护栏、上一版）见 [687](./687-housekeeper：AI 写入与护栏.md)，放在子目录 `src/housekeeper/write/`，本节的依赖说的是根目录。

使用中执行：挂在 legion/schedule 的 upkeep job 上（`registerUpkeepJob`，每台设备给自己的盘跑，不选举）。本次进程起来后第一个同步 pass 拉完就跑一次，之后 app 开着每小时一次（`UPKEEP_INTERVAL_MS`），上次跑的时刻只记在内存里，新进程照跑一次。问钟的是外壳后台服务里的 `startScheduleClock`（`useBackgroundServices`）：启动时、每五分钟、回到前台时各一次。

执行按行的同步通道分：

- `local`：直接删。
- `data` / `books`：先 `requestRemotePurge()` 再删本地（坑 [208](../pitfall/storage/208-file-deletion-does-not-survive-sync.md)）。所有回收都用这个顺序：中途断掉时本地文件还在，下一趟重新标出、再请求一次；反过来先删本地，断在两步之间就没有东西能再标出它，远端那份留到永远。先请求后删本地的窗口里同步可能把它又传上去一次，下一趟同样收回。每趟的远端删除有请求预算（`REMOTE_PURGES_PER_PASS`），超了留到下一趟——文件还在盘上，下一趟会被重新标出来。
- `remote-only`：拒绝。
- `truncate-tail` 只对 `local` 做。同步文件截尾没有现成的安全做法，拒绝并记日志。
- `demote-local` 只定义了动作，没有冷层，执行时记一条「未实现」。
- `flow`：一次删除不止一个文件（比如一本书连带线程和标注）时，marker 交 `{ path, action: "flow", subject }`，path 是点名这个 marker 的那一行的文件，由 marker 的 `carryOut` 执行；同步安全由那个流程自己负责（书靠墓碑），不走远端删除预算。marker 没有 `carryOut` 就拒绝。

每个动作在本地 `housekeeper-log.jsonl` 记一行（路径、marker、规则、理由、结果）。这个文件不同步，retention 是 `tail`，由 housekeeper 自己截。

## 现状

在跑的 marker：

| marker | 行 | 判据 |
|---|---|---|
| 通用 | `cover-failure-unreadable`、`soul-sequence`、`housekeeper-log`、`events` | 封面失败标记 30 天；`soul-sequence.json` 已没人读写，最后一次写入后 7 天；日志和 `events-*.jsonl` 各留尾部（2000 / 5000 行）。`events` 没有代码回读，是给人看的仪表 |
| `legion-run-files` | `run`、`run-brief`、`run-output` | run 文件：ledger 有它的行（`tombstonedRunIds`）。brief / output：没有任何 hot run 指向它，且 mtime 超过 7 天；折叠过的和孤儿一条规则 |
| `legion-bell` | `bell` | 已 ack 且 ack 后 14 天。重响只发生在 run 还热或 tick 响铃未记账时，run 最迟 ack 后 7 天折叠 |
| `info-daily-files` | `info-cables`、`info-daily-{briefing,articles,items,run}` | 今天以外的日切文件；cables 30 天 |
| `info-issue-expiry` | `info-shelf` | 只在采集端：日期早于 30 天的简报期。动作是 `flow`：marker 自己的 `carryOut` 走 `deleteBook` 再删索引行，索引文件本身不删（[88](../info/88-主题搜索.md)） |
| `box-intel` | `box-item` | info 留下的项：`source` 为 `cable`、`origin` 为简报、或 run 的 kind 是 `brief-issue` / `collect` / `topic-search*`（`src/box/retired.ts`）。别的项不标。旧版设备再写上来的，下一趟再收 |
| `library-unreferenced` | `library` | 没有主题、复述、收藏文章、待归档的 link intake 指着，也不在活书的 supplements 里；本机有干净 pass、持有字节、且持有早于那趟 pass 前 7 天。动作是 `flow`，走 `deleteBook` 但留下观察（[718](./718-书库按引用回收.md)） |

ledger 折叠写 ledger 行，不是纯 marker：它是 legion 自己的 upkeep job `LEDGER_FOLD_JOB`，注册在 housekeeper 之前，同一趟里先折后标，折完的 run 文件当趟就被 marker 标走。info 生成前的 prune 和阅读机启动时的 prune 都删了，重新分诊从来不 prune 的缺口也随之不存在。`info-daily-pool` 原由 collector 的 `removePoolDays` 即时处理，info 删除（2026-11）后已没有这个文件。

没回收、行上写 `never` 的：

- `info-feedback.jsonl`：同步的按行 records 文件。一台设备截尾，有 base 的对端会把删掉的行当删除接受并逐条记进 sync-trash，没有 base 的设备（新设备、base 丢了）会把行并回来。安全截尾需要新机制（水位或墓碑），没做。
- `sync-holdings/<deviceId>.json`：退役设备的 holdings 一直在远端，删了本地缓存，下一轮同步又会拉回来。要回收得先有「退役设备」这件事（删远端的 holdings），没做。

冲突副本：`conflictCopyPath` 除了 prose 合并，还在 `mergeOpaque` 里写——opaque 行（retell、rehearsal、pagination、info-cables、info-picture、info-meals、info-ask、claim、article-bodies 等）以及任何结构化合并读不懂时退回 opaque 的文件（run、box、线程）。这些副本在各自目录里 `<stem>.conflict-<digest><ext>`，palace 不认，prose 裁决（`candidateDirs` 只看 observations、根目录、`prep-*` 和其 `chapters`）也不看，没人处理。副本里是用户内容，不做删除 marker；怎么收是待办。prose 裁决的扫描本身也挂在 info 的 `checkDailyRound` 上，只在收集机跑。
