# Lumen 参考图留档

定案见 [66](../../companion/66-Lumen.md)。这些是形象的参考，不是最终资产：切层和动画照它们做，颜色和比例以它们为准。

- `lumen-front.png` — 正面主图，其余几张的参考图。
- `lumen-three-quarter-left.png` / `lumen-three-quarter-right.png` — 左右 3/4，只转眼睛加身体侧倾。
- `lumen-asleep.png` — 睡着：身体压低摊宽，火苗垂下，光变暗。
- `lumen-thinking.png` — 思考：火苗更高，核心更亮。
- `lumen-sheet.png` — 上面五张拼的对照表。
- `lumen-with-case.png` — 2026-09-15 生成的「Lumen 和红盒站在一起」，`src/ui/components/lumen/lumen-case.webp` 是从它上面抠的，角上盒子的比例也是从它上面量的（`case-box.ts` 记的就是这张图的像素）。盒子右侧和顶边那圈冷色是 Lumen 打上去的光，抠图要留着。提示词 `prompts/with-case.txt`，参考图是 `lumen-sheet.png` 和 `lumen-front.png`。
- `lumen-with-laptop.png` — 2026-12-05 生成的「Lumen 和小笔记本」（候选 v4a，用户选定），`src/ui/components/companion/companion-laptop.webp` 是从它上面抠的，干活时电脑的位置和大小也是从它上面量的（`laptop-act.ts` 记的就是这张图的像素）。图里电脑在 Lumen 左下，素材水平翻转后放到右下，左下留给红盒；翻转后电脑朝 Lumen 那一侧的冷色边光仍然朝着光源。屏幕和盖内侧边跟 Lumen 的光颜色接近，按颜色抠不干净：先手画 Lumen 一侧的边界多边形（盖子外沿、底座右端），多边形以外丢掉；多边形内靠 Lumen 一侧、屏幕区域以外的偏蓝高亮像素（`b - r > 30`，按 `b` 从 232 到 242 渐隐）当作 Lumen 的光去掉；最后在这一侧做一次 7 px 开运算清掉细丝。原图透明底，左、上、下三边直接用原 alpha。导出 440×337 webp（quality 86），约 16 KB。提示词 `prompts/with-laptop.txt`，经 Codex 的出图工具生成，参考图是 `lumen-sheet.png`、`lumen-front.png` 和 `lumen-with-case.png`。
- `concept-2026-08-26.jpg` — 2026-08-26 的「电电」概念图，Lumen 的前身。它定的八种情绪、五套日常动作和 token 喂养的能量条全部作废，留档是因为身体、眼睛、笑和火苗是从这张图上留下来的。

生成用 `gpt-image-2.5`，经 Right Code 中转（`https://right.codes`），2026-09-10。脚本 `gen.mjs`，密钥从 `/home/xinyuan/Documents/ppt-generation/.env` 读，不在脚本里。提示词在 `prompts/`：`master-noring.txt` 出 `lumen-front.png`，`set2-base.txt` 是四张状态图共用的前半段，`t-*.txt` 是各自的全文。四张状态图都以 `lumen-front.png` 为参考图生成；主图本身是第三轮候选的改图，前三轮候选没留档。
