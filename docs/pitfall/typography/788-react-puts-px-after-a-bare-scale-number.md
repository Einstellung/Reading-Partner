# 内联样式里裸数字的 `scale` 被 React 加上 px，整条声明作废

## 现象

手机通话圈用独立的 `scale` 属性从小头像的尺寸长大：`style={{ scale: phoneCall ? 1 : 44 / 157 }}`。接通时光晕只淡入不放大，量 `getBoundingClientRect()` 空闲时也是满尺寸 157px，缩放从没生效。

## 原因

React 只对它的无单位属性表里的名字原样输出数字，其余一律补 `px`。独立的 `scale` 不在表里，写出来是 `scale: 0.28px`，浏览器当作非法值丢掉，留下默认的 `none`。`transform: scale(...)` 写在字符串里不受影响。

## 解法

给 `scale`（以及 `translate`、`rotate` 这类独立变换属性）传字符串：`scale: "1"`、`` scale: `${44 / 157}` ``。验收量元素的实际尺寸，不看 style 属性写了什么。
