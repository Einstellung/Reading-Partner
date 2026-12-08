# Lumen 参考图留档

定案见 [66](../../companion/66-Lumen.md)。这些是形象的参考，不是最终资产：切层和动画照它们做，颜色和比例以它们为准。

- `lumen-front.png` — 正面主图，其余几张的参考图。
- `lumen-three-quarter-left.png` / `lumen-three-quarter-right.png` — 左右 3/4，只转眼睛加身体侧倾。
- `lumen-asleep.png` — 睡着：身体压低摊宽，火苗垂下，光变暗。
- `lumen-thinking.png` — 思考：火苗更高，核心更亮。
- `lumen-sheet.png` — 上面五张拼的对照表。
- `lumen-with-case.png` — 2026-09-15 生成的「Lumen 和红盒站在一起」，`src/ui/components/lumen/lumen-case.webp` 是从它上面抠的，角上盒子的比例也是从它上面量的（`case-box.ts` 记的就是这张图的像素）。盒子右侧和顶边那圈冷色是 Lumen 打上去的光，抠图要留着。提示词 `prompts/with-case.txt`，参考图是 `lumen-sheet.png` 和 `lumen-front.png`。
- `lumen-with-laptop.png` — 已作废（2026-12-06）。曾是干活时电脑的来源图，电脑过渡版已被下面的姿势图取代，`companion-laptop.webp` 和 `laptop-act.ts` 已删。提示词 `prompts/with-laptop.txt` 留档。
- `lumen-pose-idle.png` / `lumen-pose-think.png` / `lumen-pose-type.png` / `lumen-pose-read.png` — 2026-12-06 用户选定的四张姿势图（候选 idle-r3、think r9-r3、type-r1、read-r1）：站着、托腮手按书、敲电脑、捧书读。经 Codex 的出图工具生成，参考图是 `lumen-front.png` 加一张只定构图的早期候选（毛毡版等，未留档；think 另带 read-r1 定书的样子）；提示词原文在 `prompts/pose-*.txt`。`lumen-pose-idle-cut.png` 是 `lumen-pose-idle.png` 去底和地面光池后的透明版，去脸、按 `LIVE_BODY_CIRCLE` 对齐并沿火苗细腰切分后导出为运行用的 `companion-body.webp` 与 `companion-tuft.webp`。
- `lumen-pose-narrate.png` / `lumen-pose-narrate-cut.png` — 2026-12-06 念书姿势用的无嘴捧书图：`lumen-pose-read.png` 和它的抠图去掉画上的笑线，其余像素一个不改（逐像素比对，遮罩外改动 0 个）。做法是本地修补，不重新出图：在嘴周围框里按颜色（蓝减红大于 0 或亮度低于 242）选出笑线，外扩 4 px，用周围皮肤做调和插值（拉普拉斯填充）补平，再加上从周边量出的同幅颗粒。4 倍放大和拉高对比度都看不出原来嘴的位置。`src/ui/components/companion/companion-pose-narrate.webp` 不是重新导出的整图，而是在 `companion-pose-read.webp` 上只把嘴周围一小块换成这张图同样缩放后的像素（羽化），所以和捧书图在嘴外逐像素一致（重新编码误差平均 0.7/255），约 29 KB。app 里它只在嘴周围的椭圆遮罩里显示，嘴的位置和线宽记在 `pose.ts` 的 `NARRATE_MOUTH`。
- `lumen-pose-think-cut.png` / `lumen-pose-type-cut.png` / `lumen-pose-read-cut.png` — 上面三张的透明底版本，`src/ui/components/companion/companion-pose-*.webp` 是从它们导出的。按颜色抠不干净（身体内部近白、和米白底连通，光池和脚同色），改用 Codex 出图工具在原图上编辑：只去掉米白底和地上的蓝色光池，其余不动，提示词 `prompts/pose-cutout.txt`。和原图逐像素比，人物内部平均差 6–10（0–255），位置大小不变，只有身体纹理细节重画了。光池去掉是因为 app 里 Lumen 自己的光池一直在，换姿势时地上的光不变。导出时把 alpha<8 的噪点清零，按内容外扩 4 px 裁切，缩放到和 `companion-body.webp` 同样的密度（身体半径 158.6 px），webp quality 88，每张约 30 KB。身体圆（拟合身体两侧轮廓得到的圆）和裁切框记在 `pose.ts` 的 `POSE_SOURCE`，单位是这三张图的像素。
- `concept-2026-08-26.jpg` — 2026-08-26 的「电电」概念图，Lumen 的前身。它定的八种情绪、五套日常动作和 token 喂养的能量条全部作废，留档是因为身体、眼睛、笑和火苗是从这张图上留下来的。

生成用 `gpt-image-2.5`，经 Right Code 中转（`https://right.codes`），2026-09-10。脚本 `gen.mjs`，密钥从 `/home/xinyuan/Documents/ppt-generation/.env` 读，不在脚本里。提示词在 `prompts/`：`master-noring.txt` 出 `lumen-front.png`，`set2-base.txt` 是四张状态图共用的前半段，`t-*.txt` 是各自的全文。四张状态图都以 `lumen-front.png` 为参考图生成；主图本身是第三轮候选的改图，前三轮候选没留档。
