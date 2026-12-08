# 纯 UI v2.0 计划（第一批 + 第二批合并）

目标从 65 分到 80–85 分。边界不变：只动 `src/styles.css`、`src/ui/**`、`tests/ui/**`、`docs/ui/**` 和 `src/i18n/messages/**` 的新增 key。所有新视觉值先进 token，组件只引用 token 和原语，不写裸色值、裸阴影、裸时长。

## 一、地基（先做，单独一个 commit，后面各项都依赖它）

- 动效 token：在现有 `--duration-*` / `--ease-*` 之外加弹簧曲线 `--ease-spring`、`--ease-spring-soft`（CSS `linear()` 采样的阻尼弹簧，不支持时回落到 `--ease-emphasized`），加 `--stagger-step`。
- 动效工具类：`animate-rise`（列表项依次进场，延迟取 `calc(var(--i) * var(--stagger-step))`）、`press-spring`（按下 0.97、松开弹回）、`animate-cover-in`（封面加载后的淡入加轻缩放）。全部带 `prefers-reduced-motion` 退出，全部 `backwards` 填充，不残留 `transform`。
- 原语 `common/Stagger.tsx`：给子项写 `--i`，调用点不算延迟。
- 字阶 token：`--text-display` / `--text-title` / `--text-headline` / `--text-caption`，本轮改到的组件把 `text-[13px]` 这类任意值换成字阶。
- 封面色板 token：`--cover-{1..6}-{bg,ink,rule}`，三态主题各一套，低饱和纸墨色，和苔藓绿同一家族。

## 二、模块（地基之后并行，各自独立 worktree）

A. 排版式生成封面。新增 `shelf/cover-art.ts`（纯函数：书名 → 色板序号、版式、分行和字号，配单测）和 `shelf/GeneratedCover.tsx`。无封面的书不再是灰底首字母，而是一本排过版的书：衬线书名、细分隔线、作者或专题小字、书脊阴影和纸面微纹理。小尺寸（专题马赛克里的一格）只留书名。用在 `CoverBand`、继续阅读卡和手机书架。

B. 首页与书架构图。桌面 `Vestibule`：继续阅读改成主角卡（大封面、书名、进度条、页码和标注数），专题区改成 `auto-fill` 网格，卡宽按最小值铺满整行，不再挤在左半边；New topic 降一级视觉权重，排在最后。手机 `PhoneHome`：Meals 卡内的空白和行距收紧，书架卡高度统一，标题字阶统一。卡片悬停和按压用地基里的弹簧，列表用 `Stagger` 进场。

C. 侧栏。切换按钮在两种宽度下都固定在第一行。展开时：图标、名字、切换按钮同一行，切换按钮在细指针上视觉 32px（`coarse` 下仍 44px），名字不再被截断。收起时：第一行只有一个 44px 格子，鼠标悬停时 app 图标交叉淡化成展开按钮，点击展开；触屏上直接显示展开按钮。代价：收起状态下 app 图标不再兼任 Kris 开关，展开后或从阅读页的入口照常可用。宽度过渡时文字先淡出再收窄、先展开再淡入，不出现半截文字。

D. 阅读顶栏统一。桌面 `ReaderTopBar` 去掉满宽底线横条，左中右三组控件统一成同一套透明底加毛玻璃胶囊，图标尺寸、间距、按压反馈一致；「‹ Library」换成细线 `IconChevronLeft` 加 13px 标签。顶栏高度不变，不改阅读区几何（坑 57）。手机阅读页底部页码改成毛玻璃小胶囊，不再和正文叠字。

E. Kris 阅读态收敛。形象本体不换（换形象需要新美术稿，单独定）。阅读页内：静息时缩小并降低存在感，正文滚动时淡出，停下后回来，指针靠近或有新消息时恢复全尺寸；判定逻辑放 `.ts` 配单测。命中区保持 44px。其他页面行为不变。

F. 浮层与转场的弹簧化。`DialogSheetContent`、Popover、DropdownMenu、Toast 的进场换成弹簧曲线；桌面一级页面切换（Today / Topics / Meals / Settings）统一用一种淡入加 4px 上移；手机层级转场保持现有方案，只换曲线。阅读区容器本身不加 transform。

G. Kris 对话面板细节。空态、头部、语音按钮和输入框的关系、发送按钮禁用态，统一到地基的字阶和动效。

## 三、细节巡检

每个模块合并后，按桌面 1440、iPad 1194、手机 390 三种尺寸和三种主题截图，逐屏查：控件在不同状态下位置是否稳定（侧栏按钮那类问题）、截断、命中区、悬停、按下、禁用、聚焦环、空态、加载态、错误态、减少动效设置、暗色对比度。查出的问题列清单，逐条修。

## 四、验收

每个 commit 过 `check-ui-boundary.ts --staged`。合并后跑边界门禁、`bun run typecheck`、`scripts/t.sh` 全量（先停评审台）、`bun run build` 并确认 `@layer` 顺序。评审台 preset 新增 `v2.0` 条目，每个模块一条可点验的变更说明。

## 五、本轮不做、需要另外决定的

- 打开书时封面放大成页面的连续转场：要动 `App.tsx` 或 `src/reading/` 的挂载时机。
- 桌面阅读顶栏随滚动隐藏：顶栏要从布局流里改成浮在阅读区之上，布局在 `App.tsx`，且会改变阅读区高度。
- Kris 面板打开时正文让出空间：同样是 `App.tsx` 的布局。
- Kris 新形象、空态里基于当前页的推荐问题（需要功能层提供数据）。
