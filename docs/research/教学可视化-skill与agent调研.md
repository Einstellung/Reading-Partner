# 教学可视化：skill 与 agent 调研

核对日期：2026-12-04。星数和最近推送日期来自 GitHub 公开接口当天的读数（未列来源的星数即此）。论文数字多数是用网页摘要工具从 arXiv HTML 读出的，引用前对一遍原文；摘要工具读不出的地方写「未核实」。本文只交事实，不做取舍。

问题：伴读在聊天里讲一段书（线代剪切、注意力、反向传播）时，靠写代码渲染出可交互或会动的图。图形库本身已知，这里只看库之上的那一层：别人公开了什么，让模型能稳定地产出教学用的渲染物。

## 结论

没找到专为 ML 概念做的、由 agent 生成并公开方法的解释器。ML 方向的好例子（Transformer Explainer）是手写的。能借的是通用层：skill 的写法、规划阶段、验证回路。

现有成果按渲染栈分两派。Manim 派（TheoremExplainAgent、Code2Video、一批 Manim skill 和 MCP）输出视频，要在服务端渲染，和我们的 WKWebView 无后端形态不直接相通，但规划、布局约束、视觉评审、错误回灌这几个机制与栈无关。HTML/SVG/Canvas 派（generative-ui、visual-learning、explain-this、visual-explainer）输出能直接放进 webview 的片段，和我们的场景同构。

最值得借的五个，每个借什么：

1. generative-ui（himself65/finance-skills）：聊天内联小部件的设计规则全集。借它的结构：按动词路由图的类型、固定 viewBox 和安全区、预置 SVG 类、深浅色靠变量、点击回传 `sendPrompt`、禁用项清单。
2. VisualLearning.Skill（andrewalumkal）：教学侧最完整的一份。借先规划教学再画图（基础概念、常见误解、复杂度层次、唯一的状态模型）、元素先介绍再动、步骤必须是纯函数以便拖动进度条、一份已踩过的坑清单、独立审查员的任务书格式。
3. Code2Video（showlab）：把布局约束写进 API。借 6x6 锚点网格加 `place_at_grid` 禁止手写坐标，加评审员输出「占用表」定位到代码行，加分层修错（行、块、整段）。有消融数字。
4. TheoremExplainAgent 的提示词（TIGER-AI-Lab）：借分阶段规划（场景计划、技术实现、动画叙述）、把画布坐标上下限写死在提示里、报错回灌重试上限 5 次。它的 RAG 结果是负面的，可以省掉这一步。
5. 验证机制组合：PaperVoyager 的无头渲染加视觉模型打分加随机点击探测、GeoChat 插件的数值化重叠和越界检测、visual-explainer 的手机和桌面两档宽度联系表、visual-learning 的随机动作加不变量断言。几个机制互补，各自单用都不够。

## 一、Skill 类

### generative-ui

- 链接：https://github.com/himself65/finance-skills/tree/main/plugins/ui-tools/skills/generative-ui ，仓库 3.6k 星，最近推送 2026-11-04，MIT（页面和根 LICENSE，见 https://github.com/himself65/finance-skills ）。
- 渲染栈：HTML/SVG 片段，在宿主的内联渲染器里跑（Claude 的 `show_widget`）；宿主没有时退化为独立 HTML 文件。
- 内容（读了完整 SKILL.md，https://raw.githubusercontent.com/himself65/finance-skills/main/plugins/ui-tools/skills/generative-ui/SKILL.md ）：
  - 第一步按动词路由类型：「how does X work」出示意图（SVG），「explain compound interest」出带滑块的互动解释器（HTML），「compare」出对比表。
  - 流式顺序严格为 style、内容、script。
  - 硬规则：不加注释、字号不小于 11px、不用 emoji、不用渐变阴影发光、外层背景透明、不用 `position: fixed`、不嵌套滚动、所有显示的数字取整、两档字重（400 和 500）。
  - 深色模式必过：HTML 一律用 CSS 变量取色，SVG 用预置颜色类。
  - SVG：viewBox 固定 680 宽，安全区 x 40 到 640、y 40 到 H-40；文本必须带 `t`、`ts`、`th` 之一的类；文字垂直居中用 `dominant-baseline="central"`；单行节点 44 高、两行 56 高。
  - Chart.js 规则：canvas 解析不了 CSS 变量要写死色值；高度只设在外层 div；脚本加载用 `onload` 加 `if (window.Chart)` 兜底。
  - 外部资源只能来自 cdnjs、jsdelivr、unpkg、esm.sh（宿主 CSP）。
  - `sendPrompt(text)`：点击节点把一句话送回聊天，过滤、排序、计算则留在 JS 里做。
  - 解说文字放在回复里，部件里只放图。
- 来源声明：该 SKILL.md 自称这些规则是 Anthropic 的 Imagine 视觉套件设计规则的提取。这一说法未核实，Anthropic 官方没有公开这份规则（官方只有功能说明，见 https://support.claude.com/en/articles/13979539-custom-visuals-in-chat-and-cowork ）。若属实，文本版权在 Anthropic，仓库的 MIT 管不到那部分，照搬文字有风险；借结构和规则条目、自己重写可以避开。
- 验证回路：没有。只说「有浏览器时在浏览器里验证已保存的输出」。

### visual-learning（VisualLearning.Skill）

- 链接：https://github.com/andrewalumkal/VisualLearning.Skill ，129 星，MIT，11 个提交（https://github.com/andrewalumkal/VisualLearning.Skill ）。
- 渲染栈：单文件 HTML，SVG 加原生 JS，无构建；两种形态，导览（有字幕、进度条、倍速、章节的动画）和探索器（多个视图切换、下钻、控件、提示框）。附两份示例 HTML。
- 内容（读了完整 SKILL.md，https://raw.githubusercontent.com/andrewalumkal/VisualLearning.Skill/main/SKILL.md ，527 行）：
  - 三条不可省：事实要有读过的来源，建之前先提 2 到 3 个方案等用户选，建完每一部分要独立子 agent 审查。
  - 先规划教学再画：2 到 4 个基础概念、新手常见误解（把错的模型和对的并排放是最强的教法之一）、复杂度层次、驱动所有视图的唯一模型。
  - 导览规则：每步只一个想法，字幕 1 到 4 句，每步 4 到 10 秒；先介绍元素再让它动；用琥珀色描边标本步变化的东西；用移动的点表示传递，不留永久连线；每步末自动暂停。
  - 拖动进度条要精确：t 时刻的画面由「重放所有已完成步骤到末尾，再放当前步到进度 u」得到，所以每一步必须是纯函数，不许随机和读时钟。
  - 探索器：一个状态对象 S 是唯一事实源，视图都从它渲染；每个视图 2 到 4 个控件，控件效果必须在画面里看得见，看不见的控件砍掉。
  - 提示框写法：每句不超过 15 词、主动语态、术语第一次出现就定义；每个元素都有提示框。
  - 画面：扁平 2D，画布约 680x320，标签 14px，一个盒子里最多两行字；颜色表意，每个场景 2 到 3 个色阶；动效在探索器里 0.3 到 0.6 秒。
  - 「验证后才算完」清单：控制台报错、标签重叠、点击失效、缺提示框、浮点垃圾数（`0.30000000000000004`）、深色模式可读；导览要以 0.3 秒为步长扫一遍整条时间线查 `NaN`；每步末截图看文字溢出；探索器跑大量随机动作并断言模型不变量（例如 lag 不为负）。
  - 审查员任务书：给文件路径、学习者是谁、已同意的大纲、来源清单；让它查断言对不对、教学顺序、浏览器里的行为、前后一致；发现按「严重度、位置、问题、证据、建议」格式返回，最多两轮。
  - 已踩的坑：每帧重绘的元素会吞点击（把可点形状放静态层，动态层 `pointer-events: none`）；提示框用 `position: absolute` 包在 `relative` 容器里，不用 `fixed`，这样放进聊天部件的 iframe 也能用；缩放用 `<g>` 上的 CSS transform；触控板捏合以 `ctrlKey` 的 wheel 事件到达；SVG 里连续空格会被折叠；按 ID 前缀删除会误删。
- 它也写了内联交付：宿主有 `show_widget` 一类内联工具时转成片段，去掉 html/head/body，用宿主的 CSS 变量，避免 `position: fixed`。

### explain-this（analyticalmonk）

- 链接：https://github.com/analyticalmonk/explain-this ，24 星，MIT，最近推送 2026-10-26（https://github.com/analyticalmonk/explain-this ）。
- 渲染栈：单个 `index.html`，手写 Canvas 图，零依赖无构建，distill.pub 风格的双栏。
- 内容（读了 creating-explainers 的 SKILL.md，https://raw.githubusercontent.com/analyticalmonk/explain-this/main/skills/creating-explainers/SKILL.md ）：
  - 八步工作流：摄入、研究期事实核查、大纲（用户审批是最高杠杆的一次停顿）、脚手架、正文、图、写完后事实核查（阻塞项）、打磨。
  - 图的几种原型：步进模拟、连续动画、标签页对比、3D 旋转、参数探索；一篇 3 到 5 张图，每张图要兑现正文刚铺垫的东西，不做装饰图。
  - 模板里固化了易错的不变量（按设备像素比初始化 canvas、响应式断点）；参考文件按需读，不预先占上下文。
  - 另有 fact-checking-explainers 作为交付前的闸，要求每个可核对的断言能追到来源或真实代码。
  - 附 `evals/evals.json`，五条参考提示。
- 验证：只做事实核查，没有截图和渲染检查（页面未描述）。

### visual-explainer（nicobailon）

- 链接：https://github.com/nicobailon/visual-explainer ，约 1.15 万星，MIT（页面读数，https://github.com/nicobailon/visual-explainer ）。
- 定位：把终端里的复杂输出（表格、diff、计划）变成自包含 HTML 页面，不是专为教学。
- 值得看的机制：
  - 渲染器在装有 Chrome 和 `playwright-core` 时，按手机宽度和桌面宽度各检查一遍，产出一张联系表图，agent 看这张图而不是自己去截图。
  - 四种固定版式（各自有字体、过对比度检查的色板、间距和字号阶梯）；图表手写内联 SVG，Mermaid 只在被要求时用。
  - agent 只写一个短源文件，链接共享的 kit，由渲染器出最终页面。

### talk-to-me-in-html

- 链接：https://cdn.jsdelivr.net/npm/talk-to-me-in-html@1.2.0/README.md （npm 包 README，仓库地址未核实），MIT。
- 内容：开场用钩子而非定义；约 90 秒一节加进度条；每隔几节放一个交互（滑块、开关、一键预测）；动画只用于表示因果、流向、状态变化；回顾节有类比和「复述一遍」提示；不用文本输入框（静态文件处理不了）。
- 验证：`lint-explainer.mjs` 不开浏览器做机械检查，抓文本输入框、失效控件、窗口相对宽度、缺 reduced-motion、没标签的图节点、标签未配平；单条规则可用 `lint-allow: <rule>` 加理由豁免。它不判断是否教得好、数字对不对。

### html-explainer（ds-vibe）

- 链接：https://raw.githubusercontent.com/ds-vibe/html-explainer/main/SKILL.md ，仓库 28 星，MIT，最近推送 2026-08-12（https://api.github.com/search/repositories?q=html-explainer ）。
- 内容：开写之前强制七问访谈（含「要不要页内 AI 对话」）；篇幅预算（单页 300 到 500 行）；静态预检（至少两个可玩演示、对比度算出来 ≥4.5、SVG viewBox 留边、禁 `opacity:0` 依赖滚动触发的显示）；用 `scripts/shoot.mjs` 截图后逐张读，找裁切文字、空 canvas、重叠标签；阻塞、应改、可选三级验收门；换风格应是换 token 不是重写标记。

### Manim 系 skill

| 项目 | 星数、许可 | 内容与方法 |
|---|---|---|
| adithya-s-k/manim_skill（https://github.com/adithya-s-k/manim_skill ） | 1.4k，MIT，推送 2026-01 | 两个 skill（Manim CE 和 ManimGL，二者互不兼容），SKILL.md 只是目录，`rules/` 下按主题拆成 scenes、mobjects、positioning、latex、timing 等二十来个文件，另有 examples 和 templates；README 称示例经过测试。没有验证回路。 |
| yusuke710/manim-skill（https://github.com/yusuke710/manim-skill ） | 232，MIT，推送 2026-10 | 流程是旁白、TTS、代码、渲染、合成、查看（https://raw.githubusercontent.com/yusuke710/manim-skill/main/skills/manim-skill/SKILL.md ）。要点：默认 480p15 迭代；每句旁白对应一次 `add_subcaption`，时长取自 TTS 时间戳，写代码前先读时间戳；有字幕时序 linter，不过不许渲染；一个场景一个类以便只重渲染出问题的场景；本地浏览器查看器里用户按键截取时间点，agent 抽出那一帧读图再改；明确要求不单独写 plan 文档。 |
| NousResearch/hermes-agent 自带 manim-video（https://hermes-agent.nousresearch.com/docs/user-guide/skills/bundled/creative/creative-manim-video ） | 仓库 26.8 万星，MIT | 先写 plan.md，再写代码、渲染、拼接、审查；14 份参考文件，含 `production-quality.md`（渲染前后清单）；四套色板；「不要让所有东西满亮度」：主元素 1.0、背景元素约 0.4、坐标轴网格约 0.15；字号阶梯 48、36、30、24、20，最小 18；边缘文字 `buff >= 0.5`；每个动画后加 `self.wait()`；迭代用低画质、出片才用高画质，用 `-s` 单帧预览图对照 plan 查。常见错误清单含 LaTeX 漏 raw 字符串、写字覆盖旧字不先淡出。 |
| iart-ai/motion-skills（https://github.com/iart-ai/motion-skills ） | 2.6k，MIT | 56 个 skill、19 个包；每个 skill 是 SKILL.md 加 `references/`，视觉类 skill 带「渲染一帧、截图、检查」的交付验证回路，部分带冻帧、联系表脚本。具体内容未逐个核实。 |
| Anthropic 官方 skills（https://github.com/anthropics/skills ） | 20.4 万星；许可混合 | 没有教学可视化专用的 skill。相关的两个：webapp-testing（Apache-2.0，https://raw.githubusercontent.com/anthropics/skills/main/skills/webapp-testing/SKILL.md ）教 agent 用 Playwright 无头跑本地页面、等 `networkidle` 再截图和读 DOM、把辅助脚本当黑盒用以免污染上下文；web-artifacts-builder（https://raw.githubusercontent.com/anthropics/skills/main/skills/web-artifacts-builder/SKILL.md ）用 React、Tailwind、shadcn 打成单文件 HTML，规则只有一句「避免居中泛滥、紫色渐变、统一圆角、Inter 字体」，并建议不要预先测试以免拖慢出图。web-artifacts-builder 的许可文件未读。 |

## 二、Agent 流水线类

### TheoremExplainAgent（TIGER-AI-Lab）

- 链接：https://github.com/TIGER-AI-Lab/TheoremExplainAgent ，1.5k 星，MIT，最近推送 2025-07；论文 https://arxiv.org/html/2502.19400v2 。
- 渲染栈：Manim 加 TTS，输出 5 分钟以上的 STEM 定理讲解视频。
- 流程（论文）：规划 agent 先出场景计划，再细化到每个场景的视觉元素、动画、转场；编码 agent 把场景规格写成 Manim 代码；同一个模型兼任两者。
- 提示词（读了 https://github.com/TIGER-AI-Lab/TheoremExplainAgent/tree/main/task_generator/prompts_raw 下的文件）：
  - 目录里分得很细：`prompt_scene_plan`、`prompt_scene_vision_storyboard`、`prompt_scene_technical_implementation`、`prompt_scene_animation_narration`、`prompt_code_generation`、`prompt_fix_error`、`prompt_visual_fix_error`、`prompt_visual_self_reflection`、`prompt_manim_cheatsheet`、`code_color_cheatsheet`、`code_limit` 等。
  - `code_limit.txt` 原文大意：画面宽高为 14.22 和 8.0，中心为原点；物体 x 限制在 ±7、y 限制在 ±4；放在中心附近且互不重叠。
  - `prompt_best_practices.txt`：位置尽量相对于其他物体指定；物体与黑底异色；屏上文字要短，解释交给旁白，计算过程要完整展示；已在屏上的东西不要再淡入。
  - 场景计划提示要求考虑安全边距和物体间最小间距；代码生成提示要求对照这些边距校验所有位置。
  - 视觉自省提示（`prompt_visual_self_reflection.txt`）逐项问：重叠、出界、位置不合逻辑（逻辑流、对齐平衡、邻近分组）、杂乱、色彩、节奏、与实现计划是否一致；有问题就输出反思加完整新代码，没有就只回 `<LGTM>`。
- 验证与数字（论文表，未对照原文）：
  - 代码报错回灌最多 5 次；o3-mini 基线的累计成功率 N=0 时 0 到 7%，N=1 时 33 到 51%，N=5 时 91 到 96%。
  - 表 1 的总体成功率：o3-mini 93.8%，GPT-4o 55.0%，Gemini 2.0 Flash 14.6%，Claude 3.5 Sonnet v1 2.1%。论文称不用 agent 做不出超过 20 秒的视频，用 agent 可到 10 分钟。
  - RAG（用 Manim 文档，ChromaDB、k=2、阈值 0.5）没有帮助：o3-mini 从 93.8% 降到 82.1%，GPT-4o 从 55.0% 降到 45.8%；论文说检索到的参考「过于泛化或不相关」导致错误调用。
  - 人类做的 Manim 视频版面得分 0.73，最好的模型 0.61；论文承认普遍存在文字错位、形状重叠、大小不一。

### Code2Video（showlab）

- 链接：https://github.com/showlab/Code2Video ，2.5k 星，MIT，最近推送 2026-11-17；论文 https://arxiv.org/html/2510.01174v1 。
- 渲染栈：Manim CE 0.19.0；规划和编码用 LLM（README 称 Claude Opus 效果最好），评审用视频模型（README 称 Gemini 2.5 Pro）。
- 三个 agent（论文）：
  - Planner：先出带章节 ID、标题、摘要的大纲，再转成分镜（讲稿行加配对的动画），并从外部库取参考图和素材缓存复用。
  - Coder：各节并行生成代码；ScopeRefine 分层修错，先改出错行前后一行，再改该讲稿行对应的代码块，最后才整节重写（K1、K2 重试次数论文未给）。
  - Critic：用「视觉锚点」提示，把画布划成 6x6 网格，小元素占一格，大元素占一片；视频模型看渲染出的视频加代码，用占用表把视觉问题追到代码行；查重叠、动画遮住讲稿、大块空白。
- 提示词（读了 https://raw.githubusercontent.com/showlab/Code2Video/main/prompts/stage3.py 和 stage4.py）：
  - 编码提示规定：只准用 `place_at_grid(obj, 'B2', scale_factor=0.8)` 和 `place_in_area(obj, 'A1', 'C3', ...)` 定位，「永远不要用 `.to_edge()`、`.move_to()` 或手写坐标」；标签必须在所属物体一格之内；讲稿行只许变色，不许缩放平移；颜色用浅色十六进制；不用 3D 和复杂面板。
  - 评审提示要求输出固定 JSON（`has_issues`，`improvements` 列表含问题、解法、行号、对象），最多列 3 个最影响观感的布局问题，后一个解法的位置不得与前面的重叠。
  - 分镜提示：每行讲稿不超过 10 个词；重点节最多 3 个、最多 5 行，其余节 3 行；背景固定 `#000000`；禁坐标轴（除非必要）和外部素材。
  - 失败后重生成时附一条提示：上次没跑通，只用基础、验证过的函数，避免复杂动画。
- 数字（论文表 1、4、7）：论文没有报告执行成功率，报的是 TeachQuiz（看视频前后答题差）和美学分。GPT-4.1 骨干下完整系统美学 79.0；去掉 Planner 降到 38.1，去掉外部素材库 68.1，去掉视觉锚点 69.2，去掉 Critic 72.5。并行执行和 ScopeRefine 主要省时间：都去掉后耗时 9.7 倍。锚点网格 6x6 最好，8x8 更差（太杂）。论文提示表格列序与图注有歧义，上述美学分的对应关系需对原文。
- 与别家一致的发现：规划这一层贡献最大。

### PhysicsSolutionAgent（f20220374）

- 链接：https://github.com/f20220374/PhysicsSolutionAgent （0 星），论文 https://arxiv.org/html/2601.13453 。
- 流程：JSON 步骤解、场景规划、带 RAG 和少样本的编码、每场景子进程执行并最多 5 次报错回灌、截图式视觉精修。
- 视觉回路：每个场景截三张（开头、中间、末尾），视觉模型按量表打分并指出重叠、可读性差、内容被切；反馈变成改动指令回给编码 agent。只跑一轮，理由是控制成本和防死循环。
- 数字：32 个视频全部完成；精修带来的提升很小（版面分 3.64 到 3.66，场景内容对齐 3.31 到 3.53）；人工复核仍发现大小不等的版面和视觉问题；论文自己指出视觉模型看图不准。

### OmniManim 与其他学术工作

- OmniManim（https://arxiv.org/abs/2605.15585 ）：诊断是「代码能跑但渲染出越界、重叠、残留元素、比例失调」；方案是先让视觉 agent 预测稀疏关键帧版面（边界框），再按版面生成代码，渲染后把失败映射到对象、时间段、代码区域做局部补丁。报告 agent-only 设置下相对 Code2Video 的最终渲染成功率 0.923 到 0.986，版面质量 0.742 到 0.931。页面未提供代码。确定性检查的具体做法摘要里没有，需读全文。
- ManimCode（https://arxiv.org/abs/2611.08294 ）：用「生成、执行、审查、修订」流水线造了 24,034 条带渲染验证和视觉批评的数据，训一个 4B 模型；渲染成功率 96.6%，对未训练的 52.6%。可借的是数据流水线的形状，不是模型。无代码链接。
- ManimAgent 训练篇（https://arxiv.org/abs/2604.18364 ）：渲染器在回路里自纠正，再加 API 文档（RITL-DOC）；Qwen3 Coder 30B 加 GRPO 渲染成功率 94%。
- ManimAgent 自进化篇（https://arxiv.org/html/2606.30296 ，代码 https://github.com/jwj1342/Paper2Manim ，14 星）：把每次任务的经验存进情景记忆，成功的存「软参考例子」，崩溃修好的和视觉分提升至少 5 分的存「硬性已知坑」，由模型蒸馏成可迁移的描述（例如「公式必须左对齐」「0.3 秒转场太快」）。记忆从 0 条到 200 条，Pass@1 从 62.0 升到 84.9，反思轮数从 12.2 降到 6.5。论文自己说人工评分一致性很低（κ = -0.01），相对 RAG 的优势要谨慎看。

### Math-To-Manim、generative-manim、Manimator

- Math-To-Manim（https://github.com/HarleyCoops/Math-To-Manim ）：3.1k 星，MIT。六阶段链加 JSON 交接，`check_scene` 做 AST 语法、相机、禁用导入的静态检查，`verify_math` 用沙箱数值求值核公式。README 自述作品未经独立审查。其中的模型名称和成果声明是仓库自述，未核实。
- generative-manim（https://github.com/marcelo-earth/generative-manim ）：945 星，Apache-2.0；2023 年起的老项目；核心思路是「代码要么渲染要么崩溃」，用作确定性检验和后续训练的奖励；README 不公开系统提示词。
- Manimator（https://arxiv.org/html/2507.14306v1 ）：论文或自然语言描述到场景描述到 Manim 代码，仓库 HyperCluster-Tech/manimator（未核实）。没读到验证机制。

### 交互网页方向的论文

- PaperVoyager（https://arxiv.org/html/2603.22999v2 ）：论文 PDF 到可交互网页。流程是先写编号的「模块计划」，每个模块生成成独立 React/TypeScript 块并生成 k 次，每个候选用 Vite 构建、无头浏览器渲染、小视觉模型（Qwen3-VL-4B）对照规格打 Yes/No logit 分，留最高分的，最后由更强的模型合并成一个 `App.tsx`。评测时用一个轻量视觉 agent 随机点击拖动，一个元素点了没有可见状态变化就记为失效。失败原因分布：与提示不符 43.3%，视觉落地问题（占位「coming soon」）35.6%，幻觉 14.8%，导航卡死 6.3%。k 从 1 到 5，总分约 73.4 到 80。论文正文数字和表格有矛盾（摘要工具提示），仅作量级参考。无代码链接。
- InteractScience（https://arxiv.org/html/2510.09724v1 ，代码 https://github.com/open-compass/InteractScience ，9 星，Apache-2.0）：150 道单文件 HTML 交互科学演示题，用 Playwright 脚本点按拖动并断言 DOM，另用视觉模型按清单评。最强模型功能通过率约 41%，动作执行成功率常在 85% 以上但视觉语义分常低于 60：交互能点，画出来的科学内容却不对。评审器带清单时与人工打分的 Spearman 为 0.88，不带清单 0.38，只给代码 0.14。物理和地球科学里带动画和 3D 的更差。
- EduVisBench 与 EduVisAgent（https://arxiv.org/html/2505.16832v1 ，代码 https://github.com/aiming-lab/EduVisAgent ，32 星，许可未标）：1,154 道 STEM 题，评五项（情境可视化、图设计、图文整合、思维引导、交互性）。基线模型的网页输出普遍偏静态、图文语义错位、漏步骤；EduVisAgent 用任务规划、概念映射、推理分解、元认知评审、可视化五个 agent，得分 81.6，对比 v0 的 58.2 和 Claude 3.7 Sonnet 网页输出的 54.6。
- ViviDoc（https://arxiv.org/html/2603.27991 ，无代码）：规划 agent 先出「文档规格」，每个知识单元带一份交互规格，用 State（状态变量和推导）、Render（状态怎么映射成画面）、Transition（操作怎么改状态）、Constraint（读者该发现的不变量）四段描述；用户可在写代码前改规格。比起裸 agent，交互质量从 3.24 升到 4.58（模型打分）。其评估器只做结构检查，Playwright 功能检查用在基准评测里。
- Google Generative UI（https://arxiv.org/html/2604.09577 ）：系统提示约 3K 词，分目标、规划与思考指引、示例、技术说明、动态字段；服务端提供图像生成和搜索接口；样式用 Tailwind CDN；另有 9 个后处理器，修常见的确定性错误（注入客户端错误上报、修 JS 解析问题、补 Tailwind 指令、转义属性字符、删脚本里错放的引用、修占位素材等）。对比：完整提示词在 LMArena 上 Elo 1553，最小提示 1496，去掉「理念」段 1451；把风格细化到颜色和字体后版面更一致。输出错误率：Gemini 3、2.5 Pro、2.5 Flash 为 0%，2.0 Flash 29%，2.0 Flash-Lite 60%（论文给的是模型层面的错误率，没给含后处理器的整体错误率）。

## 三、MCP 和画布工具类

- Manim MCP：abhiemj/manim-mcp-server（667 星，MIT，最后推送 2025-05）、paulnegz/manim-mcp（22 星，MIT，含 CLI 和 agent 模式）、wstcpyt/manim-mcp（19 星，Apache-2.0），均为「传代码和场景名、返回渲染出的视频」的薄封装；manimgl-mcp 在 PyPI（https://pypi.org/project/manimgl-mcp/ ，25 个工具，含生成代码和多 agent 流水线）。以上星数和许可来自 https://api.github.com/search/repositories?q=manim+mcp 。没有读到它们内部的验证或布局约束，视为只提供「渲染」这一个动作。
- Excalidraw MCP App（https://github.com/excalidraw/excalidraw-mcp ）：5.7k 星，页面标 MIT，最近推送 2026-03；用 MCP Apps（MCP 官方扩展，服务端返回可交互 HTML，直接在聊天里渲染；页面列出的兼容客户端有 Claude、ChatGPT、VS Code、Goose）流式画手绘图，带视口相机控制。页面未写它怎么教模型元素格式，未核实。另有 yctimlin/mcp_excalidraw（2.7k 星，MIT，MCP 加 Claude Code skill，https://api.github.com/search/repositories?q=excalidraw+mcp ）。
- GeoGebra：tiwe0/GeoChat（https://github.com/tiwe0/GeoChat ，135 星，Apache-2.0）是本地优先、自带 API key 的桌面 app，聊天旁边一块 GeoGebra 画布，LLM 经原生工具调用读画布、建构造、跑动画；按题目自动挑选内置数学 skill（插件带 55 个）；校验用数值读回、文字框重叠与出界检测、连续帧截图，README 自己声明这些不等于完整视觉验收。YZDame/GeoGebra-Studio（27 星）和 123pc/Geogebra_mcp（7 星，MIT）等较小。GeoGebra-Studio 的许可是 GPL-2.0，不能搬（https://api.github.com/search/repositories?q=geogebra+mcp ）。
- Desmos：只找到几个无星或极少星的社区实现（https://api.github.com/search/repositories?q=desmos+mcp ），官方无 MCP。
- 其他：Whiteboard MCP（https://github.com/Whiteboard-MCP/Whiteboard-MCP ）给 agent 一块画布，未核实内容。「边讲边画」的白板家教有 Tutori、EchoAI、ChatTutor 等小项目（搜索结果，未逐个核实：https://github.com/4xiaxia/ChatTutor 、https://github.com/WhaleFell/EchoAI ），以及用 Excalidraw JSON 做语音同步白板的论文 https://arxiv.org/pdf/2603.25870 。

## 四、教学类实例（尤其 ML）

- Transformer Explainer（https://github.com/poloclub/transformer-explainer ，9.3k 星，MIT）：Svelte、D3 和 ONNX Runtime，浏览器里跑 GPT-2 small（1.24 亿参数）；输入自己的文字看注意力权重和中间计算，有温度、top-k、top-p 滑块；悬停词高亮注意力（https://poloclub.github.io/transformer-explainer/ ）。手写，不是 agent 生成；可当「好的标准」参照。
- 没找到：由 agent 生成并公开提示词或 skill 的反向传播、注意力解释器。搜索只返回通用解释器 skill（上文 visual-learning、explain-this、talk-to-me-in-html）和 Manim 视频 skill。
- Claude 自己的内联视觉：官方 2026-03 上线，Claude 用 HTML 现场生成，聊天里点击视觉元素会向 Claude 发一条后续提示，手机 app 不渲染，Opus 表现最好（https://claude.com/blog/claude-builds-visuals 、https://support.claude.com/en/articles/13979539-custom-visuals-in-chat-and-cowork ）。

## 五、可借鉴的做法

规划

1. 先画「教学地图」再写 UI：基础概念、常见误解、层次、唯一的状态模型（visual-learning 第 1 节）。Code2Video 的消融里去掉 Planner 掉得最多，与之同向。
2. 交互规格用四段：State、Render、Transition、Constraint（ViviDoc）。Constraint 写的是读者该发现的不变量，可兼作后面断言的来源。
3. 按动词路由图的类型：「怎么运作」出示意图，「解释 X」出带滑块的解释器，「对比」出对比表（generative-ui）。
4. 阶段拆开：场景计划、视觉分镜、技术实现、旁白、代码（TheoremExplainAgent 的 prompts_raw 目录）；每步的输出是下一步的输入。
5. 用户在回路里的 skill（visual-learning、explain-this）都停下来等用户选方案或批大纲；聊天内联场景里等不等，这几份都没有给出做法。

写代码时的约束

6. 布局约束放进 API 而不是放进劝告：给命名的网格槽位和落位函数，禁止手写坐标（Code2Video）。网格 6x6 比 8x8 好。
7. 把画布的数字写死：安全区、坐标上下限、最小字号、字号阶梯、间距下限（TheoremExplainAgent 的 `code_limit`；generative-ui 的 680 宽 viewBox 和 40 边距；Hermes manim-video 的 18 字号下限和 `buff >= 0.5`）。
8. 每个元素先介绍再动；一步一个想法；变化的东西用统一的标记高亮；传递用移动的点而不是永久连线（visual-learning）。
9. 步骤做成纯函数，进度条按「重放到 t」得到画面（visual-learning）。
10. 状态单一来源，视图都由它渲染；可交互的控件要有可见后果，没有就砍（visual-learning）。
11. 宿主差异写成清单：CSP 允许的 CDN、canvas 不认 CSS 变量、不要 `position: fixed`、不要嵌套滚动、按 ID 前缀删除的坑、每帧重绘吞点击（generative-ui、visual-learning）。
12. 点击回传：图里的元素点一下，把一句话送回聊天让模型接着讲（generative-ui 的 `sendPrompt`，Claude 官方内联视觉也这样）。
13. skill 文件的形态：短 SKILL.md 做路由，细则放 `references/` 按需读，加模板和可运行示例（manim_skill、explain-this、visual-explainer）。模板里固化易错的不变量（explain-this 的设备像素比初始化）。
14. API 文档做 RAG 的证据不一致：TheoremExplainAgent 里 RAG 让成功率下降；ManimAgent 自进化篇里 Manim 代码 RAG 把 Pass@1 从 68.5 抬到 83.3（相对纯视觉反思）。TheoremExplainAgent 另外在提示里直接放了精炼的速查表（`prompt_manim_cheatsheet`、`code_color_cheatsheet`），不依赖检索。

验证回路

15. 报错回灌设上限（5 次是 TheoremExplainAgent 和 PhysicsSolutionAgent 共同的选择），再失败就缩成「只用基础稳妥写法」重生成（Code2Video）。分层修错（行、块、整段）比整段重写省时省 token（Code2Video：去掉后 9.7 倍耗时）。
16. 确定性后处理先于模型修复：Google 的 9 个后处理器处理常见低级错误，另有客户端错误上报注入页面（Generative UI 论文）。
17. 无浏览器的静态检查：linter 抓失效控件、缺标签、无响应式处理（talk-to-me-in-html）；预检清单抓裁切 viewBox、对比度（html-explainer）。
18. 无头渲染后的数值检查：重叠、出界、文字框是否溢出（GeoChat 插件，OmniManim 的结构化诊断），比让视觉模型看图便宜，也更稳；GeoChat 自己声明这不等于完整视觉验收。
19. 截图给视觉模型时，抓固定关键帧（开头、中间、末尾，PhysicsSolutionAgent）或多档宽度联系表（visual-explainer 的手机加桌面）；让评审者输出固定 JSON，含问题、行号、对象，最多 3 条（Code2Video）；没问题就只回一个固定标记（`<LGTM>`）。
20. 视觉模型回路的收益证据不一致：Code2Video 去掉 Critic 美学分降约 6.5；PhysicsSolutionAgent 只跑一轮，版面分基本没变。要上就先测。
21. 多生成几份挑最好的：PaperVoyager 对每个模块生成 k 份，渲染后用小视觉模型打分，留最高分（k 从 1 到 5 约涨 7 分）。
22. 随机动作加不变量断言，测探索器的模型（visual-learning）；点击探测，点了没有可见变化的元素算失效（PaperVoyager）；按 0.3 秒扫完整条时间线查 `NaN`（visual-learning）。
23. 交互能点不等于内容对：InteractScience 里动作成功率高、语义分低。内容正确性要单独验：对照书里那段原文的断言清单；评审模型带清单时与人工的一致性高得多（0.88 对 0.38）。visual-learning 和 explain-this 都把「断言有来源」做成交付门，并规定不确定的要在页面上标出来。
24. 独立审查：另起一个不参与构建的子 agent，只读不改，按固定任务书审（visual-learning）；没有就自己重读，并告诉用户这次审查不独立。
25. 把踩过的坑存进记忆：成功案例作软参考，修好的失败作硬性已知坑，模型蒸馏后存（ManimAgent 自进化篇，数字有保留）。
26. 迭代用低成本档，出终稿才用高档（yusuke710 和 Hermes 的 Manim skill 的 `-ql` 与 `-qh`）。

## 六、许可汇总

我们的仓库是 PolyForm Strict。下列均为 MIT 或 Apache-2.0，复制提示文字允许，但要保留版权和许可声明（Apache 另需保留 NOTICE 与改动说明）。

- MIT：TheoremExplainAgent、Code2Video、Math-To-Manim、manim_skill、yusuke710/manim-skill、visual-learning、explain-this、html-explainer、talk-to-me-in-html、visual-explainer、iart-ai/motion-skills、hermes-agent、transformer-explainer、finance-skills（此仓库下 generative-ui 的版权归属见上文）。
- Apache-2.0：generative-manim、GeoChat、InteractScience、Anthropic 的 webapp-testing。
- 不能搬：GeoGebra-Studio（GPL-2.0）。
- 许可未标或未核实：EduVisAgent、PhysicsSolutionAgent、Paper2Manim、web-artifacts-builder。

## 七、未核实与没找到

- generative-ui 里「规则来自 Anthropic」的说法；Anthropic 官方没有公开对应文件。
- talk-to-me-in-html 的 GitHub 仓库地址、星数。
- Excalidraw MCP 如何教模型元素格式、有没有速查表。
- OmniManim、ManimCode、ViviDoc、PaperVoyager 无代码链接；其中几篇的数字来自摘要工具读 HTML，PaperVoyager 的正文与表格自相矛盾。
- I-WebGenBench（https://arxiv.org/abs/2606.00750 ）：取回的摘要与 PaperVoyager 的内容雷同，无法确认，未采用。
- Google Generative UI 的 PAGEN 数据集是否已发布：论文称公开，Google 博客称「即将」，未核实。
- 没找到：专为 ML 概念做、由 agent 生成的公开解释器 skill；任何一个项目对「聊天内联、手机 WKWebView、无后端」这个约束的实测。
