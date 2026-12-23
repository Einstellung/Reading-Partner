# 设计文档索引

编号全局唯一，新文档取下一个空号，按领域放进对应文件夹。

- [00 项目共识](./00-项目共识.md) — 愿景、项目定位、总体共识与否掉的方案

## reading

- [01 交互设计](./reading/01-交互设计.md) — 产品交互定稿与三层记忆模型
- [03 陪读交互-通话模型](./reading/03-陪读交互-通话模型.md) — 陪读的通话隐喻、通道与界面布局
- [09 学习机模式](./reading/09-学习机模式.md) — AI 开车带着共读的第二种关系
- [12 图片讲解](./reading/12-图片讲解.md) — AI 拿论文的图讲解，fig 卡片与看图
- [31 读完之后的梳理与讲](./reading/31-读完之后的梳理与讲.md) — 读完一本书到和 AI 梳理成一场讲
- [39 epub支持调研](./reading/39-epub支持调研.md) — 读代码得出的 EPUB 支持路线
- [41 引文展示](./reading/41-引文展示.md) — 带原话的页码引用怎么显示
- [44 大纲与排练](./reading/44-大纲与排练.md) — 对着大纲讲，AI 在排练里的角色
- [64 epub纸页](./reading/64-epub纸页.md) — EPUB 与 PDF 同为纸页，分页表与字体
- [67 HTML文档](./reading/67-HTML文档.md) — 网页摄入成书内文档与辅助资料
- [70 手机读EPUB](./reading/70-手机读EPUB.md) — 手机上的 EPUB 重排阅读与划线
- [74 手机PDF课堂](./reading/74-手机PDF课堂.md) — 手机打开 PDF 直接进 AI 带读的课堂
- [77 手机EPUB课堂](./reading/77-手机EPUB课堂.md) — 手机读 EPUB 时进和 iPad 同一堂书级课堂
- [79 手机EPUB翻页](./reading/79-手机EPUB翻页.md) — 手机 EPUB 左右翻页，屏页与分页表的换算
- [82 手机阅读外壳](./reading/82-手机阅读外壳.md) — 收起的工具栏、长按选中、Highlight 与 Ask、Marks 和 Prep 页签
- [688 有声阅读](./reading/688-有声阅读.md) — 对 Lumen 说读书，端上 Kokoro 朗读 EPUB，跟读高亮与锁屏控制；Experiments 设置页
- [707 合订本：从材料清单成书](./reading/707-合订本：从材料清单成书.md) — Muse 找材料，Lumen 把一份材料清单初加工、编成一本 EPUB 放进主题，再照常阅读
- [1007 聊天内的交互讲解图](./reading/1007-聊天内的交互讲解图.md) — 伴读写代码，端内离线检查并在原回复里呈现交互图

## soul

- [02 AI核心与memory设计](./soul/02-AI核心与memory设计.md) — agent 框架选型与 memory 机制
- [05 AI接入备忘](./soul/05-AI接入备忘.md) — pi-ai 接入、OAuth 与流式接口实测
- [25 子agent与上下文隔离](./soul/25-子agent与上下文隔离.md) — legion/subagent 的契约
- [48 记忆：观察与statement](./soul/48-记忆：观察与statement.md) — 观察与 statement 两个记忆仓
- [55 legion](./soul/55-legion.md) — run、调度与按能力指派的 worker 底座
- [58 蒸馏器与dream](./soul/58-蒸馏器与dream.md) — 记忆之上的蒸馏与回收
- [61 palace与desk](./soul/61-palace与desk.md) — palace 与 desk 的定义与登记
- [71 soul](./soul/71-soul.md) — 唯一的 orchestrator：soul
- [72 聊天的可见性与steer](./soul/72-聊天的可见性与steer.md) — 工具流可见性、回执、派工单与 steer
- [75 两档模型](./soul/75-两档模型.md) — 对话档与日常档，任务归档由程序定
- [87 回合运行时迁到pi-durable](./soul/87-回合运行时迁到pi-durable.md) — 每设备一个 SQLite 库、一个 Harness，落盘、恢复、换代与四个阶段
- [686 只读代码沙盒](./soul/686-只读代码沙盒.md) — run_code：模型写 JavaScript，在 Worker 里的 QuickJS 中只调读工具算数

## info（已停止）

2026-11-25 停止，代码已删，信息收集改在 app 外完成，app 只保留书内贴链接和导入。下列文档留作历史，不再维护。

- [17 信息源系统](./info/17-信息源系统.md) — 源的描述格式、站点登录与正文抽取
- [21 info收藏与reading打通](./info/21-info收藏与reading打通.md) — info 材料怎么进 reading
- [24 联网搜索](./info/24-联网搜索.md) — 让两边对话能搜互联网
- [33 语音简报](./info/33-语音简报.md) — 语音简报的交互、TTS 选型与实测
- [35 简报漏斗](./info/35-简报漏斗.md) — 采集判断四步漏斗与条目池
- [36 采集端与阅读端](./info/36-采集端与阅读端.md) — PC 采集、移动端消费的分工
- [56 YouTube访谈接入](./info/56-YouTube访谈接入.md) — yt-dlp 取字幕并蒸馏访谈
- [57 登录态浏览器取材与computer-use](./info/57-登录态浏览器取材与computer-use.md) — 登录态浏览器读 X 与 GUI 模型
- [60 info：白宫与Red Boxes](./info/60-info：白宫与Red Boxes.md) — info 管线重做：盒子与秘书
- [63 情报局：研究室、专项组与态势](./info/63-情报局：研究室、专项组与态势.md) — 情报局编制、态势与质量规则
- [65 加工手册：常态模型、日更列表、滚雪球与稿](./info/65-加工手册：常态模型、日更列表、滚雪球与稿.md) — 从条目到稿的加工方法
- [69 源模型：索引、叙事源、用户带来的与快照](./info/69-源模型：索引、叙事源、用户带来的与快照.md) — 供给侧的源分类与质量判断
- [83 办公室与红盒子](./info/83-办公室与红盒子.md) — info 的家：格子柜里一条线一个红盒，桌上是今天要看的，批注发回去干活
- [84 X链接摄入](./info/84-X链接摄入.md) — 贴一个 X 链接，按形态落成可读文档；两条取材路，待在终端电脑上实测
- [86 AI驱动的链接摄入](./info/86-AI驱动的链接摄入.md) — 贴任意链接，通用 AI 用工具按编号读到真内容再入库；落地闸在代码里，先只测 X
- [88 主题搜索](./info/88-主题搜索.md) — 对 Lumen 说在关注什么，来回问清主题，在 X、arXiv、GitHub 上搜并顺链接读原文；结果是照 PDB 每晚一期的简报书，卢明在门口对话里递过来，进 info 自己的书架，题大了出专题册
- [91 专题调研](./info/91-专题调研.md) — 只看这一次的主题搜索：报种子论文，学术题只搜 arXiv 和 Hugging Face，出一份简报边读边和卢明聊，确认的意见原地出新版，满意了移进阅读；用户的判断留作这个题的标签
- [92 引文扩展与第二轮查询](./info/92-引文扩展与第二轮查询.md) — 专题调研从种子和认过的论文取 S2 推荐、被引和引用（S2 不通时 OpenAlex），作为新的 RRF 流进候选池；判完第一轮按空着的子题补一轮查询，还空就在书里直说；预算、闸、评估实验和拆片
- [93 信息侧的名词](./info/93-信息侧的名词.md) — Intel（信息）是区域名，入口 Today、Briefs、Meals；卢明准备的文档只叫 Brief（简报），分 Daily 和 Study；Briefing 退役，旧简报界面关在一个常量后面

## meals（已迁出）

三餐模块（含营养、菜库、采购与语音备餐调度）已于 2026-12-06 独立迁出至 `health-partner`，本仓库仅保留历史设计文档以备追溯：

- [73 三餐：周计划、采购单与偏离](./meals/73-三餐：周计划、采购单与偏离.md) — 按身体目标算热量蛋白的一周快手三餐：开场问答、程序解克数、采购单与偏离
- [671 三餐：菜库、备餐与做饭时的语音](./meals/671-三餐：菜库、备餐与做饭时的语音.md) — 计划天数由用户定，先问再出草稿；程序把关入库的多菜系菜库，一锅最多 3 顿；无勾选的备餐页，开始后挂语音，卢明报进度、程序重排时间线

## companion

- [15 语音输入](./companion/15-语音输入.md) — 按住说话：桌面 STT 与 iOS 本机听写
- [27 实时语音](./companion/27-实时语音.md) — 边说边聊的实时语音路线
- [45 陪伴的形态](./companion/45-陪伴的形态.md) — 第一版陪伴：被唤起的语音可视化
- [66 Lumen](./companion/66-Lumen.md) — Lumen 的形象与常驻位置
- [68 Lumen与盒子的交互](./companion/68-Lumen与盒子的交互.md) — Lumen、公文盒与派工的交互；角落只当入口，盒里的项和简报都进卢明的对话窗
- [89 安卓语音](./companion/89-安卓语音.md) — 安卓上和 iOS 一样的通话：独立 `:voice` 进程跑共享 Rust 引擎（Silero、Smart Turn、Qwen3-ASR、Kokoro），8 GB 以下不给入口；七个切片
- [90 桌宠的名字与自我介绍](./companion/90-桌宠的名字与自我介绍.md) — 可设的名字（默认 Kris）随账号同步；每回合 prompt 开头三句常驻身份，能做什么由 about_app 工具按 places 和工具清单生成
- [136 混合语音架构](./companion/136-混合语音架构.md) — 快的前台陪聊、难题 delegate 给后台，结果落盒再念
- [1021 macOS原生语音与下线云端STT](./companion/1021-macOS原生语音与下线云端STT.md) — macOS 26+ 补齐苹果原生语音，全 PC 下线硅基流动与 cpal 录音
- [1036 电台与统一声音底座](./companion/1036-电台与统一声音底座.md) — 统一声学底座 src/voice（capability）与电台领域 src/radio-station（domain）：声道仲裁、Announcer 与可插拔角色、分阶段迁移切片
- [1037 长期播音与声画锁相文字底座](./companion/1037-长期播音与声画锁相文字底座.md) — 原生批量队列与滑动预合成、`playhead` 权威播放头、iOS 锁屏/线控/中断恢复、通用声画锁相文字流底座

## ui

- [22 手机形态](./ui/22-手机形态.md) — 手机端的定位与形态
- [30 shadcn迁移](./ui/30-shadcn迁移.md) — 组件迁到 shadcn/ui 与浮层规矩
- [51 侧栏外壳](./ui/51-侧栏外壳.md) — 平板和桌面的常驻左侧栏
- [52 配色](./ui/52-配色.md) — 纸加苔绿的配色与 token
- [53 封面与书架页头](./ui/53-封面与书架页头.md) — 书架与主题页页头、封面样式
- [54 阅读器侧栏并排](./ui/54-阅读器侧栏并排.md) — 宽屏阅读器侧栏并排、窄屏抽屉
- [81 多语言](./ui/81-多语言.md) — 一个语言选项管界面和 AI，九种语言，自写的类型化 t()
- [1023 栅格与节奏](./ui/1023-栅格与节奏.md) — 顶层页面骨架 PageScaffold、间距刻度与行高 token、ListRow 四种密度、卡片悬停不动
- [1030 动效架构](./ui/1030-动效架构.md) — 布局一步到位、transform 带动；浮动 chrome 不进快照；View Transition 名字表；一套控件语言

## platform

- [11 iOS-TestFlight发布](./platform/11-iOS-TestFlight发布.md) — iOS 上架 TestFlight 的清单与 CI
- [13 账户同步](./platform/13-账户同步.md) — 跨设备全量同步的引擎
- [18 iOS-Google登录](./platform/18-iOS-Google登录.md) — iOS 上 Google Drive 登录的做法
- [19 iOS侧载安装](./platform/19-iOS侧载安装.md) — 无开发者账号的 iPad 侧载
- [23 Android落地调研](./platform/23-Android落地调研.md) — Android 端的落地状态与做法
- [37 结构与架构优化](./platform/37-结构与架构优化.md) — 架构审计 22 项的记录与计划
- [50 删除](./platform/50-删除.md) — 删除一本书与同步的删除模型
- [59 同步：持有清单与裁决](./platform/59-同步：持有清单与裁决.md) — 按持有清单裁决的同步模型
- [76 桌面自动更新](./platform/76-桌面自动更新.md) — 桌面版从 GitHub Releases 自更新
- [78 分享](./platform/78-分享.md) — iOS 双向分享：Share Extension 进 Lumen 对话和书库，openin 往外交文字和链接
- [80 回收](./platform/80-回收：retention、garbage marker 与 housekeeper.md) — palace 行的 retention、领域登记的 garbage marker、每晚执行的 housekeeper
- [85 workshop与bindery](./platform/85-workshop与bindery.md) — 材料加工能力的 capability 目录；bindery 把任何材料装订成 EPUB
- [560 iOS开发验收环境](./platform/560-iOS开发验收环境.md) — Mac mini 与 Linux+CI+USB 真机两套 iOS 构建验收环境的搭法、日常循环和能验范围，云 Mac 重建步骤
- [665 账号登记](./platform/665-账号登记.md) — Google 登录后换 Supabase 会话，把账号和设备登记到自己的后端（supabase/）
- [687 housekeeper：AI 写入与护栏](./platform/687-housekeeper：AI 写入与护栏.md) — AI 在沙盒里改数据副本，housekeeper 比对改动、过五类护栏再落盘，留上一版可撤；最早接的三餐已迁出
- [713 试用与买断](./platform/713-试用与买断.md) — 3 个月全功能试用后一次性买断 9.99 美元；强制登录、Supabase 后端、RevenueCat、离线宽限 7 天
- [718 书库按引用回收](./platform/718-书库按引用回收.md) — 没有主题、复述、收藏、待归档 intake 或活书 supplement 指着的书，在使用中走 deleteBook（留下观察）；只在有干净 pass、持有字节超过 7 天的设备上收
- [723 后台失败上报](./platform/723-后台失败上报.md) — dream 和蒸馏每次失败往 Supabase 插一行代码、名字和数字，不带消息原文和用户内容
- [725 免费起步](./platform/725-免费起步.md) — 没有 API key 的人也能开始用：18 岁及以上、连 OpenRouter 账号、每账号一次性 Gemini 欢迎额度（未排期）
- [726 演示模式](./platform/726-演示模式.md) — `bun run demo` 在浏览器里用假宿主和场景数据跑真 app：假 AI 按脚本流式回答、假语音通话，正式构建折叠掉
- [1038 订阅与额度定价](./platform/1038-订阅与额度定价.md) — 免费同时 1 本书、9.99 美元 BYOK 一次性买断、含 AI 额度月度订阅与永不过期 Credit 加量包；Apple/Google/邮箱验证码三端登录、Cloudflare Pages 官网、Creem（MoR）与国内税务节奏

## pitfall

实测踩到的坑，一坑一文件，索引见 [pitfall/README.md](./pitfall/README.md)。

## feedback

用户报上来的现象与处理，不占编号，索引见 [feedback/README.md](./feedback/README.md)。

## research

调研级文档，不占编号，索引见 [research/README.md](./research/README.md)。

## north-star

认定要做、不在当前规划内的方向，索引见 [north-star/README.md](./north-star/README.md)。

## assets

调研原文、探针数据与图片，由各文档直接链接。
