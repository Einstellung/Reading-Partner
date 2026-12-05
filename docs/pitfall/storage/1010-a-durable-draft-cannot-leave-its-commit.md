# 1010 Durable 文档草稿在提交后失效

## 现象

用 faux provider 跑真实的 durable 回合，`read_pages` 和 `run_code` 都发回了来源引用，随后 `render_visual` 却把一段短书页和一个整数判成超过 16 KiB。用同版本的 `@earendil-works/chord` 单独验证，提交前能序列化草稿里的 `{"value":4}`，提交后对同一个对象调用 `JSON.stringify` 会抛 `TypeError: Cannot use a settled overlay`。

## 原因

`tx.doc` 的嵌套对象仍由事务的 overlay 持有。从提交回调返回对象时，返回值仍指向草稿。提交结束后再遍历它，序列化失败被工具归入数据校验错误。

## 解法

在提交回调内取出独立的 JSON 值。工具的回合状态保存为 JSON 字符串，在事务内解析、修改并写回。事务外只拿解析出的值。用 `tests/visuals/tool/durable-visual.test.ts` 验证两类来源在真实工具事务之后还能过检和落盘。
