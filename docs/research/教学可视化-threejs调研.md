# 教学可视化：three.js 生成调研

> 陪伴要在聊天里用代码讲书里的段落，three.js 是候选之一（Manim 和通用讲解 skill 另有人查）。本文只查别人已经公开的、能让 LLM 写好 three.js 场景的东西，尤其是教学用途，不查 three.js 本身，也不做选型。事实查证日期 2026-12-04；star 数来自 GitHub API 同日读数；查不到或只见二手来源的标"未核实"。

---

## 摘要

现成的东西分四类，质量差别很大。

1. 版本与 API 陷阱清单。three.js 官方在 `docs/llms.txt` 里直接给 LLM 写了四条指令（import map、不要用 r128 那类旧 CDN、WebGL 与 WebGPU 怎么选、TSL）。社区的 CloudAI-X/threejs-skills（4.8k star，MIT）把"旧写法 → r186 写法：原因"逐条列成 Common Mistakes。这是最成熟、最容易搬的一类。
2. 通用 three.js 技能包（emalorenzo、dgreenheck、mrgoonie、OpenAEC、mint 等）：内容是场景、材质、性能、R3F，面向做网站和游戏，没有讲课场景的内容（坐标尺度、标注、滑块、分步）。
3. 渲染验证类 MCP 和插件：能无头打开页面、截图、读场景图、抓控制台错误。paprika3d（Apache-2.0）最完整，mcp-3d-llm 只在目录站见到。
4. 真正面向教学的：AlgeBench（MIT）把场景限定成 JSON DSL 加 schema 校验，自带线性变换、梯度下降地形、transformer 的现成课；joonsp/threejs-skills（MIT）的 science-visualiser 是"机制讲解"方法，附截图 QA 清单和踩坑记录。AetherViz Master（1.8k star，MIT）是最流行的"主题 → 3D 教学网页"提示词，但它钉在 r134、没有任何验证步骤，只适合当反面参照。

值得借的四个，各借一件事：

- three.js 官方 llms.txt 加 CloudAI-X 的 Common Mistakes：借"版本钉死 + import map + 旧 → 新 → 原因"这一格式，作为我们提示词里的陷阱表。
- AlgeBench：借"限定词汇表 + schema 校验 + 研究/教学设计/场景构建/校验/评估分段"，也就是先别让模型自由写 three.js，而是让它填教学对象（向量、网格、曲面、滑块）。
- paprika3d：借"渲染后读场景图，用数字报错"，例如"Never visible: ToyCar (0.0338 units)"，比让模型看截图可靠。
- joonsp/science-visualiser：借"每个数标 src 或 est"的诚实标注、QA 清单和窄屏（390x844）截图一遍。

在 iPad 上，要先解决的是 WebGL 上下文数：WebKit 源码里主线程活动上下文上限是 16，超出后最老的被回收；聊天里一条消息一个 canvas 会很快撞上。three.js 手册给的解法是单 canvas 加 scissor，或者离屏渲染后复制到 2D canvas。没有任何一个现成项目处理"长聊天里很多个 three.js 场景"，这块要自己设计。

---

## 逐项记录

### three.js 官方 llms.txt

- 仓库里有 `docs/llms.txt`（5404 字节）和 `docs/llms-full.txt`（378970 字节），后者含 TSL 全文，作为提示词太大。[文件列表](https://github.com/mrdoob/three.js/tree/dev/docs)，站点入口 [threejs.org/llms.txt](https://threejs.org/llms.txt)。构建脚本在 [utils/llms/build.js](https://github.com/mrdoob/three.js/blob/dev/utils/llms/build.js)，即从文档站自动生成。
- 开头的"Instructions for Large Language Models"原文要点（[docs/llms.txt](https://threejs.org/docs/llms.txt)）：旧写法 `cdnjs.../r128/three.min.js` 标成 WRONG；正确写法是 `<script type="importmap">` 映射 `three` 和 `three/addons/` 到 jsdelivr 的 `three@0.187.0`，再 `import * as THREE from 'three'`、`import { OrbitControls } from 'three/addons/controls/OrbitControls.js'`；默认用 WebGLRenderer，只有要 TSL、compute、node 材质时才用 `three/webgpu` 的 WebGPURenderer 并 `await renderer.init()`。
- 当前最新发布是 r187，2026-10-30（[release](https://github.com/mrdoob/three.js/releases/tag/r187)），许可证 MIT（[package.json](https://github.com/mrdoob/three.js/blob/dev/package.json)）。
- 只有四条，不覆盖 Clock 废弃、相机、光照、释放资源这类实际出错点。可以直接整段拿来用，但要自己补。

### CloudAI-X/threejs-skills

- 13 个技能（fundamentals、geometry、materials、lighting、textures、animation、loaders、shaders、postprocessing、interaction、performance、react-three-fiber、asset-pipeline），目标 r186，R3F 9.8，MIT，4.8k star，26 次提交。[仓库](https://github.com/CloudAI-X/threejs-skills)
- 每个 SKILL.md 结构固定：Quick Start、分主题、WebGPU 与 TSL、Common Mistakes、See Also（[README](https://github.com/CloudAI-X/threejs-skills/blob/main/README.md)）。13 个文件合计约 315 KB（实测），单个 20 到 30 KB，不能整包塞进聊天提示词，只能挑。
- Quick Start 带完整可运行例子：`WebGLRenderer`、`setPixelRatio`、一盏 DirectionalLight 加一盏 AmbientLight、`Timer`、`renderer.setAnimationLoop`、resize，再给 import map（[fundamentals/SKILL.md](https://github.com/CloudAI-X/threejs-skills/blob/main/skills/threejs-fundamentals/SKILL.md)）。
- Common Mistakes 写成"错误写法 → 正确写法：原因"，例子（同一文件）：`THREE.Clock` 在 r183 废弃改用 `Timer`；`build/three.min.js` 在 r161 移除，浏览器里要 ES module 加 import map；`three/examples/jsm/` 在标准 import map 下解析不了，要写 `three/addons/`；`renderer.outputEncoding` 已不存在，用 `outputColorSpace`；`physicallyCorrectLights` 已移除，点光源和聚光灯按坎德拉给强度；`PCFSoftShadowMap` 在 r182 废弃；`mesh.dispose()` 不释放几何、材质和贴图。
- 释放资源写得细：遍历材质的贴图逐个 `dispose`，最后 `renderer.dispose()` 和 `renderer.forceContextLoss()`（同一文件第 380 到 392 行附近）。这条和聊天里多场景的上下文问题直接相关。
- README 声称每个 JS 块都当 ES module 解析过、每个 import 路径都在包里核对过，没有"跑起来看过"的说法；仓库里没有评测。BestHub 的报道只有三个定性对比（加了 `setPixelRatio` 和 resize、加了 Draco、GLSL 变量写对），没有数字，且报道时仓库还是 946 star，内容是旧版（[文章](https://besthub.dev/articles/three-js-gets-ai-skills-structured-knowledge-boosts-3d-code-generation-8d58aa13d74d)）。
- 缺的：教学场景要的东西，比如相机怎么框住一个向量场、坐标轴和标注怎么画、尺度怎么定。

### AlgeBench

- 交互式 3D 数学课加实时 AI 讲解，MIT，8 star，作者 Ilkay Benian。[仓库](https://github.com/ibenian/algebench)，README 称需要自己的 Gemini key。
- 场景是 JSON，不是 JS：`schemas/lesson.schema.json`（128 KB）规定每种元素，每种元素一份说明放在 `.agents/skills/lesson-builder-scene-builder/reference/objects/`，如 `vector`（`from`、`to`、`color`、`label` 支持 LaTeX）、`animated_vector`（用 math.js 表达式，滑块 id 和时间 `t` 可用）、`surface`、`parametric_surface`、`vector_field`、`tensor`、`chart`。AGENTS.md 称表达式由 math.js 求值，渲染基于 MathBox 和 three.js（[AGENTS.md](https://github.com/ibenian/algebench/blob/main/AGENTS.md)）。
- 仓库自带与我们话题重合的课：[matrix-transformations.json](https://github.com/ibenian/algebench/blob/main/scenes/matrix-transformations.json)（线性变换）、gradient-descent-terrain.json（梯度下降地形）、transformer-architecture.json、eigenvalues.json。体量分别约 100 KB、50 KB、388 KB（实测），含术语表、分步和讲解提示。
- 课程构建是多 agent 分段：研究加教学法（并行）、课程设计、每个场景一个场景构建 agent（并行）、语法校验、教学评估、必要时定点修。[orchestrator](https://github.com/ibenian/algebench/blob/main/.agents/skills/algebench-lesson-builder/SKILL.md) 里模型指派是研究 Sonnet，教学法、课程设计、场景构建 Opus（校验和评估段的模型未读）。
- 场景构建 agent 的要求里有几条对我们有用（[scene-builder SKILL.md](https://github.com/ibenian/algebench/blob/main/.agents/skills/lesson-builder-scene-builder/SKILL.md)）：先算好坐标再写 JSON；3D 空间模拟三个轴用相同跨度，否则球会变形；`prompt` 字段放不给用户看的"教学提示"（颜色约定、强调什么、后续问题）。
- 校验是脚本：schema 校验加内容校验（表达式安全等），能自动修的修（[validator SKILL.md](https://github.com/ibenian/algebench/blob/main/.agents/skills/lesson-builder-validator/SKILL.md)，我只读了开头）。未见渲染截图这一步（未核实）。
- 运行时钉在旧版：`index.html` 用 CDN 加载 `three@0.137.0` 的 UMD 构建和 `examples/js` 里的 OrbitControls（[index.html](https://github.com/ibenian/algebench/blob/main/index.html)）。它依赖 CDN，不能离线。
- 取舍：DSL 路线的好处是模型不会写出黑屏、不会用废弃 API、天然可校验；代价是表达力被词汇表框死，词汇表要自己维护。它证明了线性变换、损失地形、网络结构这三类能用有限的对象表达。

### paprika3d 与 3JSBench

- paprika3d：three.js MCP server 加 Claude Code 插件，Apache-2.0，9 star，面向"让 agent 做 three.js 游戏和 3D 页面"。[仓库](https://github.com/Keeno-Corp/paprika3d)，[AGENTS.md](https://github.com/Keeno-Corp/paprika3d/blob/main/AGENTS.md)。需要 Chrome 和 Node。
- 工作方式：无头 Chrome 打开页面，用可暂停、带种子的时钟；`look` 返回文本加截图，文本里有"屏幕上有哪些物体、占比、哪些从未出现及原因（在相机后面、视野外、太小）"，也报 z-fighting 并给出数字建议（"移开至少 0.00054 单位，或设 polygonOffset"）。`eval` 能在页面里对 `scene`、`camera`、`renderer` 跑任意 JS。页面不需要改（[README](https://github.com/Keeno-Corp/paprika3d/blob/main/README.md)）。
- 效果数字是项目自己跑的：Sonnet 5.5 通过全部检查的物体比例 66% → 86%（每组 150 次），Opus 5.5 63% → 78%；带 glTF 模型的页面"模型加载且尺寸正确" 1/11 → 9/11（样本小）。检查项来自 3JSBench。这些是厂商自报，未复现。
- 它的 skill 里有"插件把一个 0.0338 单位的玩具车判为 Never visible，而截图看起来没问题"的例子，说明单看截图会漏尺度错误。
- 3JSBench：three.js 论坛上的帖子，作者 frvnk 称来自 instaplay.ai 的经验，列了三类常见失败：闪烁、不可见的面、物体互相穿插；检查的具体做法帖子没写，榜单数字未核实（[帖子](https://discourse.threejs.org/t/3jsbench-a-benchmark-for-llm-generated-three-js-objects/95137)）。
- 相关学术数据：WorldBench（arXiv 2610.10622）发现用截图判和用源码判在五个模型的体素世界上有 32% 的要求项意见不一致，纯看代码的判官对被删掉的五项功能里四项仍给满分；它的做法是真的运行、控制时钟、从多个视角看（[摘要](https://arxiv.org/abs/2610.10622)）。WorldCoder-Bench（arXiv 2606.01869，NeurIPS 2026）说失败主要是"状态模式漂移和交互链断裂"，不是缺场景元素（[摘要](https://arxiv.org/abs/2606.01869)）。两者都是整世界生成，比我们的单个讲解场景难得多，只用作"光看代码和光看截图都不够"的佐证。

### joonsp/threejs-skills

- 四个 Claude Code 技能：living-anatomy、living-diorama、photo-freeze-frame、science-visualiser。MIT，3 star。[仓库](https://github.com/joonsp/threejs-skills)。
- 方法是"契约先行、并行 builder、集成、对抗评审加截图 QA"；README 自报旗舰构建约 400 万子 agent token、5 到 6 小时，用 Vite + TypeScript 工程，需要 GPU 和 Playwright。整套对聊天里的一次回答是过重的，借的是里面的做法。
- science-visualiser 的原则（[SKILL.md](https://github.com/joonsp/threejs-skills/blob/main/skills/science-visualiser/SKILL.md)）：物理模拟驱动动画，不手工打关键帧；一份 spec 文件是唯一事实来源，每个数标 `src`（引用）或 `est`（估计加理由），界面上注明哪些是估计。
- QA 清单（[qa.md](https://github.com/joonsp/threejs-skills/blob/main/skills/science-visualiser/references/qa.md)）：脚本化的无头截图，`VIEWPORT=390x844` 跑一遍手机宽度；检查取景是否装得下、黑斑、平滑着色是否生效、HUD 与画面一致、切换语言后所有标签是否更新。文中称脚本截图找出了约十个类型检查和测试都没发现的真 bug。
- 踩坑记录（[lessons.md](https://github.com/joonsp/threejs-skills/blob/main/skills/living-anatomy/references/lessons.md)）：Chromium 约 136 起无头 WebGL 要加 `--enable-unsafe-swiftshader`；SwiftShader 软渲染约 2 到 5 fps，不能据此做性能判断；资源全部本地托管后离线可用；顶部放三四个实时数字加一张可关的说明卡，说明卡不超过 40% 视口高；默认取景比直觉更紧；标签在视角过渡时先隐藏。

### 通用技能包和其他

| 项目 | 许可证 | star | 要点 |
|---|---|---|---|
| [emalorenzo/three-agent-skills](https://github.com/emalorenzo/three-agent-skills) | MIT | 81 | 100+ 条规则按影响分级，释放资源和渲染循环排最前；移动端规则建议关抗锯齿、像素比上限 1.5（[mobile-optimization.md](https://github.com/emalorenzo/three-agent-skills/blob/main/skills/three-best-practices/rules/mobile-optimization.md)）；声明汇编自 three.js 官方 llms 分支和 Utsubo 的 100 条技巧 |
| [dgreenheck/webgpu-claude-skill](https://github.com/dgreenheck/webgpu-claude-skill) | MIT | 1.3k | 只讲 WebGPU 与 TSL，建议 r171 以上；注明 Safari 为 preview |
| [mrgoonie/claudekit-skills](https://github.com/mrgoonie/claudekit-skills) | 仓库无 LICENSE 文件，GitHub 未识别 | 2.2k | `threejs` 技能 3.8 KB 加约 20 个 reference，细节未读；许可不明，不要拷 |
| [Impertio-Studio/Three.js-Claude-Skill-Package](https://github.com/Impertio-Studio/Three.js-Claude-Skill-Package) | MIT | 40 | 24 个"确定性"技能，含 errors-rendering；内容未读 |
| [mintdotgg/mint-threejs-skills](https://github.com/mintdotgg/mint-threejs-skills) | MIT | 127 | 绑定付费的 Mint MCP，偏游戏；其 verification-policy 反过来要求没经批准不得开浏览器截图，和我们的需要相反 |
| [andyhuo520/aetherviz-master](https://github.com/andyhuo520/aetherviz-master) | MIT | 1.8k | 见下 |
| cursor.directory 的 [three.js 规则](https://cursor.directory/rules/three.js)、madebyaris 的 R3F `.mdc` | 未核实 | 未核实 | 搜索摘要显示前者是"你是 React、three.js 专家，回答简洁"一类通用角色提示，后者带"常见错误与修正"表；两个页面我没能读到原文（后者来自搜索摘要，前者请求被限流） |

AetherViz Master 的 SKILL.md（11.6 KB，中文）：要求只输出一个完整 HTML 文件、零外部依赖却又"必须通过 CDN 引入 Three.js r134 与 OrbitControls 的内联简化版、Tailwind、KaTeX"；按学科切配色；矢量用 `ArrowHelper`；物理用内联 Verlet 或 Euler 加 `THREE.Clock`；有侧栏、滑块、可折叠测验面板；一个 `detectRenderMode` 关键词函数决定纯 3D、SVG 或混合。文中没有验证步骤，没有释放资源，没有关于多个场景的内容（[SKILL.md](https://github.com/andyhuo520/aetherviz-master/blob/main/SKILL.md)）。可借的只有"教学页面骨架"（学习目标、公式、滑块、重置、随机实验）和"3D 之上叠 SVG 标注，用 `vector.project(camera)` 同步位置"这一做法。

### MCP 服务器

- [threejs-devtools-mcp](https://github.com/DmitriyGolub/threejs-devtools-mcp)：MIT，144 star，对运行中的 three.js 应用查看和修改场景、材质、着色器。各目录站写的工具数不一致（52 和 59 都见到），以仓库为准（未核实）。偏调试，不偏生成。
- web3d-mcp-server：把提示词细化 → 场景计划 → `scene_data` → `validate_scene` → 生成 R3F 代码，MIT（目录站标注），[Glama 页面](https://glama.ai/mcp/servers/dev261004/web3d-mcp-server)，[仓库](https://github.com/dev261004/web3d-mcp-server)，star 未核实。"先出结构化场景描述，校验后再出代码"的分段与 AlgeBench 同路。
- mcp-3d-llm（也叫 canvas3d-mcp）：只在 Glama 目录见到，`render_scene` 在无头浏览器里按多个相机角度截图，`validate_scene` 查控制台错误、空白 canvas、像素细节，并要求页面把场景挂到 `window.__scene` 才能做场景图检查，`inspect_scene` 导出场景树（[render_scene](https://glama.ai/mcp/servers/eduardosm123/mcp-3d-llm/tools/render_scene)）。我没找到 GitHub 仓库和许可证，不能借。
- [Hello3DLLM](https://github.com/aidenlab/Hello3DLLM)：MIT，1 star。LLM 只能调 `change_model_color`、`scale_model` 这类固定工具，不写代码；是"闭集工具"路线的最小例子，没有验证环。
- Google 的 [three-live](https://github.com/google/three-live)（Apache-2.0，561 star，README 声明非官方支持产品）：把"LLM 写的标准 three.js"在端上编译成 Android、iOS（RealityKit）原生渲染，并提供给 AI 编码 agent 的无头 4 宫格 PNG 联系图。走原生路线，和我们 WKWebView 的方案不是一条路，只记一笔。

---

## LLM 写 three.js 的已知失败和各项目的对策

- 用旧版本写法：官方 llms.txt 的第一条就是纠这个（`three.min.js` 的 r128 CDN）；CloudAI-X 逐条列旧 → 新；Runoob 的教程建议提示词里写明版本（该教程用 0.187.0）并指定 CDN、import map、`OrbitControls`、`setAnimationLoop()`（[教程](https://www.runoob.com/threejs/threejs-ai-workflow.html)，二手来源）。
- import 路径对不上：`three/examples/jsm/` 与 import map 的 `three/addons/` 冲突（CloudAI-X 同上、Runoob 同上）。AetherViz 和 AlgeBench 的做法是钉旧版 UMD 绕开 import map，代价是停在 r134、r137。
- 黑屏：缺光源、相机朝向错、canvas 在进入 DOM 前就设尺寸（[svilenkovic 排障页](https://www.svilenkovic.com/3d/three-js-troubleshooting) 列出前三点中的缺光源、相机朝向和 DOM 未就绪；我没找到 LLM 专属的黑屏统计）。paprika3d 对策是渲染后读场景图；AlgeBench 的对策是 DSL 根本不暴露这类选项。
- 尺度和取景错：物体太小或在相机外，截图看不出来（paprika3d 的 Never visible 例子）；AlgeBench 要求三轴等跨度，否则球变形。
- 闪烁、看不见的面、互相穿插（3JSBench 帖子列出）；paprika3d 用数字给出修法。
- 代码里有但从不执行：WorldBench 的"纯代码判官给满分"那一条。含义是验证必须运行。
- 来回修补变糟：three.js 论坛上有开发者称"修一个坏两个""越长越幻觉"（[AI is a big fat lie](https://discourse.threejs.org/t/ai-is-a-big-fat-lie/89864)），属个人经验，不是统计。对策是短回合、每次重新生成而不是在原代码上叠补丁（这是我的推断，不是该帖结论）。

---

## 可借鉴的做法

1. 提示词里钉版本并给 import map，加 5 到 10 条"旧 → 新 → 原因"。条目可从 CloudAI-X 的 fundamentals Common Mistakes 里挑与教学场景有关的（Clock、`three/addons/`、色彩空间、光照强度、dispose），MIT 可以拷并保留版权声明。官方 llms.txt 同样可用。
2. 先限定词汇再放开。AlgeBench 的对象表（vector、animated_vector、surface、vector_field、tensor、chart、slider）覆盖了线性变换、损失地形、网络结构；是否整个走 DSL，还是只提供一个小型辅助库（建轴、画箭头、贴标签、取景）让模型调用，要看我们要的自由度，这里不下结论。
3. 验证时读场景，不只看图：物体是否在视锥内、屏幕占比、包围盒尺寸、相邻面是否共面、控制台错误；把结果写成带数字的文字喂回模型（paprika3d 的 `look`、mcp-3d-llm 的 `validate_scene`）。同时保留截图，因为 WorldBench 显示两种判官会互相漏。
4. 分段：先出结构化描述（要讲什么、几步、每步看什么），再出场景，最后校验与评估（AlgeBench；web3d-mcp-server）。各段模型强度可不同。
5. 教学内容的诚实标注：每个数字标来源或估计（science-visualiser 的 `src`/`est`）。对我们是"书里的数"和"为了画出来而假设的数"要在图上区分。
6. 把踩坑写成文件，每次迭代更新（joonsp 的 `lessons.md`；我们自己的 `docs/pitfall/` 同类）。
7. 窄屏截图必做一遍（390x844），说明卡限高，标签在视角动画时隐藏。
8. 标注用 DOM 叠加，用 `vector.project(camera)` 同步位置（AetherViz 的做法）。比 Sprite 文字清晰；这条清晰度和无障碍的好处是我的判断，AetherViz 没写理由。

---

## 在 iPad 上的约束

- WebGL2：iOS Safari 从 15 起支持（[caniuse](https://caniuse.com/webgl2)）。import map 从 iOS 16.4 起支持（[caniuse](https://caniuse.com/import-maps)），低于此版本只能走打包。我们的最低 iOS 版本要对照确认。
- WebGPU：Apple 工程师在论坛里答复，Safari 的功能开关不作用于 WKWebView，iOS 26 起默认开启（[论坛](https://developer.apple.com/forums/thread/770862)）。另有一篇报告 iOS 26.4 上 iPhone 15 的 WKWebView 出现 WebContent 与 GPU 进程崩溃，同样流程在 iPad 上稳定，无结论（[论坛](https://developer.apple.com/forums/thread/822200)，标题提 WebGPU/WebGL，正文未点名 API）。three.js 官方说默认用 WebGLRenderer，WebGPURenderer 用于 TSL 和 compute。教学场景用不到后两者，这是我的判断，不是出处里的话。
- WebGL 上下文数：WebKit 源码里 `maxActiveContexts = 16`（主线程），`maxActiveWorkerContexts = 4`，超出时控制台报"There are too many active WebGL contexts on this page, the oldest context will be lost."（[WebGLRenderingContextBase.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/canvas/WebGLRenderingContextBase.cpp)，我在 2026-12-04 读 main 分支，第 200 行附近）。three.js 手册的说法是"通常约 8 个，第 9 个创建时最老的丢失"（[multiple-scenes](https://github.com/mrdoob/three.js/blob/dev/manual/pages/multiple-scenes.html)），两者不一致；有 Bugzilla 条目称启用 GPU 进程后无上限，另一条称某情形下限制突然变成 8（来自搜索摘要，未逐条读，未核实）。真实 iPad 上的数要自己测。
- 手册给的两种解法（同上）：一个全屏 canvas 垫在后面，每个"虚拟 canvas"是普通元素，按元素位置用 scissor 把各自场景画到对应区域，只用一个上下文，资源也只上传一次；或者离屏渲染后复制到每个元素里的 2D canvas，没有合成限制但每帧要复制，更慢。聊天里滚动出屏的场景要停渲染、释放上下文是我的建议，没有现成项目这样做。CloudAI-X 的清理流程里 `renderer.dispose()` 加 `renderer.forceContextLoss()` 是现成的释放写法。
- 内存：iOS 上早有"Total canvas memory use exceeds the maximum limit"的报告，iOS 12 时是 224 MB（[Apple 论坛](https://developer.apple.com/forums/thread/112218)，新系统的数值各帖不一）。WebKit Bug 300782（2025-10 提，2026-03 仍 NEW）报告 iOS 18 上重 WebGL 页面被内存压力杀掉后自动重载成循环，杀之前没有 JS 可见的信号，也不触发 `webglcontextlost`（[bug](https://bugs.webkit.org/show_bug.cgi?id=300782)）。结论是不能指望靠事件兜底，要控制同时存活的场景数和贴图大小。
- 像素比：emalorenzo 的移动端规则把上限设为 1.5，CloudAI-X 设为 2（见上两项目文件）。iPad 的 `devicePixelRatio` 通常是 2（常识，未单独查证）；要在真机上取舍。
- 包体：three r187 经 jsDelivr 压缩的构建，实测 `three.module.min.js` 392,177 字节（gzip 89 KB），它依赖的 `three.core.min.js` 422,062 字节（gzip 105 KB），合计约 814 KB，gzip 约 195 KB；`three.webgpu.min.js` 491,842 字节（gzip 123 KB）。这是整包数字；用打包器按需引入会更小，我没有测。OrbitControls 等 addons 另算。
- 离线：官方 llms.txt、CloudAI-X 的 import map、AetherViz、AlgeBench 都从 CDN 加载。我们要把 three 和用到的 addons 放进应用包，import map 指向本地。joonsp 的 lessons 里也写"全部本地托管，应用才能离线"。
- 沙箱：让模型自由写代码就要隔离执行。AlgeBench 的 DSL 加表达式安全检查是一种做法；自由代码要不要放进沙箱 iframe，WebGL 在其中是否可用，我没有查证。

---

## 许可证

我们是 PolyForm Strict；可以拷的是宽松许可的提示词文字，GPL/AGPL 不行。

- 可拷（需保留版权与许可声明）：three.js 官方（MIT）、CloudAI-X（MIT）、AlgeBench（MIT）、joonsp（MIT）、emalorenzo（MIT）、dgreenheck（MIT）、AetherViz（MIT）、paprika3d（Apache-2.0，另需保留 NOTICE，与 PolyForm Strict 的相容性由发起人定）。
- 许可不明，不拷：mrgoonie/claudekit-skills（无 LICENSE 文件）、mcp-3d-llm（找不到仓库）。
- 没有查到 GPL/AGPL 的相关项目；`Nankawa-Chie/lite3d` 在 GitHub 搜索里显示 AGPL-3.0，内容未读，与本题关系不大。
- 依赖层面：three.js MIT。AlgeBench 的 MathBox 另有 MIT（[unconed/mathbox](https://github.com/unconed/mathbox)，最近提交 2023-05，已停更）。TensorSpace（[仓库](https://github.com/tensorspace-team/tensorspace)，Apache-2.0，最近提交 2022-12）这类现成的 3D 神经网络可视化库同样已停更，未评估能否替代自写。

---

## 未核实和没做的

- 没有看到任何公开项目把"书里一段 → 讲解用 three.js 场景"做成聊天内联且验证过的；AlgeBench 最近，但它是独立课程站，不是聊天内联。
- 没有找到 three.js 教学场景的 LLM 失败率统计；3JSBench 的方法和榜单、paprika3d 的提升数字都是自报。
- 各 skill 包我只通读了 CloudAI-X 的 fundamentals 和 performance 的 Common Mistakes、joonsp 的 lessons 和 qa、AlgeBench 的 orchestrator 和 scene-builder、AetherViz 全文；其余按 README 和目录判断。
- 没有在真实 iPad 上跑任何 three.js 场景，上下文上限、内存和 WebGPU 都需要真机验证（见 `docs/platform/560` 的真机流程）。
- 没有评估这些做法的取舍和选型，也没有看 Manim 和通用讲解技能（另有人负责）。
