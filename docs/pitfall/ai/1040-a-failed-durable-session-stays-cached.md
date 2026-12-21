# 1040 pi-durable 的 Session 碰到一次存储错误就永久失效，运行时却一直被缓存

## 现象

iPad 上一段时间里，划线对话发出去的问题写进了线程文件，却没有回答；换一条划线发"哈喽"也一样，要等重启 app 才恢复。重试也没用。

## 原因

pi-durable 在自己的提交里遇到存储错误（`database is locked`、IPC 失败、磁盘错误）时，不重试，直接让整个 Session 失败：之后每个调用都抛 `SessionFailed`（"close and reopen it"），只经 `onReport` 报一次 `{ kind: "storage_failed" }`。app 的 `onReport` 只打 `console.warn`，`readingDurable()` 继续交出这个已经死掉的运行时，直到进程重启。eebfa02e 只在打开失败时重试，管不到打开之后才死的情况。另外，回合的失败行只画在屏上、不进线程文件，关掉对话或 webview 被 iOS 回收重载后再打开，只剩一条没有回答、没有报错、没有重试按钮的问题。

## 解法

`createReadingDurableSlot` 收到 `storage_failed`（或 `SessionFailed`）就放掉这个运行时并关掉它，下一次 `readingDurable()` 重新打开；正在跑的回合以失败结束、给出重试，重试落到新运行时上。打开过程中就失败的运行时不交出去。重新打开对话时，最后一行是读者的、超过停摆窗口（90 秒）无人回答、本机也没有在跑的回合，就补一行失败并给重试（`reading/turn/unanswered.ts`）。见 `src/reading/turn/durable-runtime.ts`、`src/reading/session/use-call.ts`。
