# 1002 回合结束时最后一帧 view 被丢，回答落盘了屏上却是一行空白

## 现象

门口对话里模型回答完，回答已写进当天的对话文件，屏上那一行却是空的；切走再回来重读文件才出现。真机连续复现两次。

## 原因

两处叠在一起。

1. 对话的 view 是串行 watch（`conversation.watch()`）：监听器还在跑上一帧时，新提交折叠成待送的一帧。`runPlaceTurn` 在回合 settled 后先 `unfollow()`，`stop()` 把待送的那帧直接丢掉，`asRows`（`reading/turn/book-turn-rows.ts`）用「最后送到的那张 view」定稿。那张 view 里回答还是空的流式占位行，定稿成一行空的、非流式的 ai 行。占位行和落地行的 ts 都是 `startedAt + 1`。
2. thread store 随后宣布落地的回答，`door-arrivals.ts` 的 `withArrivedRow` 见屏上已有同 role 同 ts 的行就跳过，空行留着。

## 解法

- `followActiveView` 返回 `{ stop, end }`。`end()` 停掉 watch，等正在跑的那次回调返回，再开一个同窗口的 watch 读当下的 view 交给 `onValue` 一次。`runPlaceTurn` 和 `resumedPlaceTurn` 的 settled 里 `await` 它，定稿用的就是回合结束时的 view。后台 run 自己会读 `conversation.context()` 定稿，仍用 `stop()`。
- `withArrivedRow` 遇到同 role 同 ts、已经不在流式、文字和落地的不一样的 ai 行，用落地的替换它；文字相同仍跳过，流式中的行留给回合自己画。

测试：`tests/legion/durable/follow-view.test.ts`（用闸门把监听器卡在一帧上，回合结束后 `stop()` 丢帧、`end()` 交出最后状态），`tests/ui/components/companion/door-arrivals.test.ts`。
