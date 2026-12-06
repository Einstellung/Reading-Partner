# 听写的释放命令挂断了刚接通的通话

## 现象

iPhone 上点卢明开通话，通话刚起来就断，或者根本听不到它开口。之前在门口聊天、通话页或任何对话里按住说过话才会出现，没按住过的不会。iPad 上通话期间离开一个按住说过话的对话（阅读对话、三餐对话、课堂、门口聊天）也会把通话挂掉。

## 原因

`HoldToTalk` 卸载时，只要按住过就发 `release_microphone`。Swift 的 `releaseMicrophone` 原来会顺手结束活着的通话（`takeConversation()` → `stop(reason: "released")`），再停 SpeechOut、关 AudioFront。手机门口聊天和通话页把 `voice` 设成 `composerVoiceDuringCall(live)`，通话一 live 按住条就卸载，这条释放命令在插件的串行链上排在 `start_conversation` 后面执行，把刚接通的通话挂了。iPad 的门口不收按住条（`callLive={asPhone && live}`），但通话期间离开任何按住过的对话，按住条照样卸载、照样发这条命令。单测把这五条路径都跑出来过（`tests/ui/components/chat/dictation-release-during-call.test.tsx`，把 JS 那道闸去掉就是五个红）。

## 解法

两头都改。Swift：`releaseMicrophone` 先照旧停掉听写 run，有通话时到此为止，通话、SpeechOut 和 AudioFront 都不碰；没有通话时行为不变。挂通话只归 `stop_conversation`。JS：`NativeConversation` 从发 `start_conversation` 之前一直到 `stop_conversation` 返回都举着 `ai/voice/call-signal.ts` 的信号，`HoldToTalk` 卸载前用 `releasesOnUnmount` 问一下，通话在接通或进行中就不发。这样插件还是旧版本的包也不会挂断。以后任何会被别的界面顺带发出的"收尾"命令，都不能结束它不拥有的会话。
