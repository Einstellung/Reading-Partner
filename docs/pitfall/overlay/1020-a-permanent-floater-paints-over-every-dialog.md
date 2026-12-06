# 常驻的浮层画在每个对话框的背板上面

## 现象

桌面首页点 Update 胶囊开更新对话框，右上角 Lumen 的通话键照样是一个亮白的圆，压在暗片上面，像是还能按。按下去没有反应。所有从 app 本身开的对话框都这样，不只这一个。

## 原因

坑 211 立阶梯时的前提是「floating 那几格是从 app 上开出来的临时浮层，开着它们的时候 app 本身不会再开对话框」，所以 dialog 留在 50，从浮层里开的对话框另走 floatingDialog（1050）。Lumen 的顶行（通话键、头像）不是临时的：它在每一页都在，`LumenTop` 把它放在 `OVERLAY_Z.floatingTop`（1001），而且是 `fixed`、在根堆叠上下文里。于是 1001 压 50，任何从 app 本身开的对话框的背板都在通话键底下。

按不动是因为模态框开着时 Radix 把 `body` 设成 `pointer-events: none`，通话键继承了它：`elementFromPoint` 打在通话键中心返回的是背板。画的顺序错了而命中测试是对的，和坑 103、211 一样只能看屏幕。

## 解法

dialog 那格挪到所有非模态面之上：`OVERLAY_Z.dialog` 改成 `z-[1050]`，在 floatingTop（1001）之上、anchored（1100）之下。模态框开着时没有任何别的面该够得着，从哪儿开的都一样，所以 floatingDialog 和没人用的 pageDialog 删掉，`CallBubble`、`DoorChat`、`LumenCallScreen` 外面那层 `OverlaySurface layer="floating"` 也删掉。`OverlaySurface` 只剩 `lock` 一种：执照页在整条阶梯（包括 anchored）之上，从它里面开的确认框要走 lockDialog。

护栏在 `tests/ui/components/ui/overlay-z.test.tsx`：dialog 那格高于 toast、page、floating、floatingTop，低于 anchored；不声明面的确认框落在 dialog，执照页里的落在 lockDialog。
