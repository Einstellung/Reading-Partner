# 724 发布包里 `e.constructor.name` 是一个字母

## 现象

dream 和蒸馏的失败记录（dream-state.json 的 `lastError`、`distill-failed` 的 `errorName`）取的是 `e.constructor.name`。开发时看到的是 `ModelCallError`、`TypeError`，发布包里自己定义的错误类会记成 `r`、`t` 这种字母。

## 原因

`vite build` 默认用 esbuild 压缩，模块内的类名一起改短。实测：

```
class ModelCallError extends Error { constructor(m) { super(m); this.name = "ModelCallError"; } }
class PlainError extends Error {}
```

压缩后 `constructor.name` 分别是 `"r"`、`"t"`，`name` 是 `"ModelCallError"`、`"Error"`。内置类（`TypeError`、`DOMException` 的 `AbortError`）不受影响。

## 解法

记错误名用 `e.name`（`platform/std/errors.ts` 的 `errName`），要区分的错误类在构造函数里自己写 `this.name`。不要靠 `constructor.name` 或类名做判断。
