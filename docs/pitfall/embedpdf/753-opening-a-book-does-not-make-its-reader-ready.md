# 书打开后，阅读器可能还接不到跳页

## 现象

桌面和 iPad 演示中，从书架打开门口对话，点《Frankenstein》第 37 页的红盒卡片，正确的划线对话已打开，阅读小卡仍可能显示第 1 页。再点「回到阅读」，书页才跳到第 37 页并选中划线。

## 原因

`open-book.ts` 挂载阅读器后就返回。EPUB 的 `FlowReaderPane` 等引擎打开后才调用 `onView` 和 `onInitialized`。跨书卡片等 `openBook` 返回就接着调 `goToPage` 和 `openAnnotation`。这时线程数据已读入，能开对话，`viewRef.current` 却可能还为空，跳页和选中划线都收不到。

## 解法

依赖页面或划线落点的跳转应等目标书的阅读器就绪，再调用 `navigate` 和 `selectAnnotations`。验收时进实际书页核对页码和选中的划线，也核对对话是否打开。现有门口卡片可用「回到阅读」触发 `onPositionClick`，在已就绪的阅读器上再定位一次。
