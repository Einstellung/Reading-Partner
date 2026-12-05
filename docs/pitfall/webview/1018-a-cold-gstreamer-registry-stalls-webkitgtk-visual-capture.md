# 1018 GStreamer 插件缓存为空时，WebKitGTK 的首帧截图会卡住

## 现象

用空的 `XDG_CACHE_HOME` 在 Xvfb 验收 Linux 桌面版。交互图已回报 `ready`，第一次采集 SVG `foreignObject` 截图时主页面却停帧。实测 WebKitGTK 2.52.6 从给 `Image.src` 赋值到 `onload` 用了 1.78 秒，父页面的动画帧间隔为 1.79 秒。随后 `drawImage` 用 1–2 毫秒，PNG 编码用 6–7 毫秒。同进程再截时，`onload` 在约 1 毫秒内到达。

## 原因

首次截图期间，GStreamer 扫描插件并写 `gstreamer-1.0/registry.x86_64.bin`。打开 `GST_DEBUG=GST_REGISTRY:5` 确认扫描耗时约 1.75 秒。给空缓存只放入 GStreamer registry，停帧降到 64 毫秒。只放入 fontconfig 缓存或关闭 WebKit 合成，仍停帧约 1.78 秒。用 `gst-inspect-1.0` 单独扫描插件也出现 `Xlib: extension "DRI2" missing`。

## 解法

Linux 无头验收若要测应用本身的截图耗时，先在同一个虚拟显示和隔离的 `XDG_CACHE_HOME` 下运行 `gst-inspect-1.0 coreelements > /dev/null`，再启动应用。预生成 registry 用 1.79 秒，应用首帧的 `Image.src` 到 `onload` 缩短到 42 毫秒，父页面最大帧间隔为 54 毫秒。
