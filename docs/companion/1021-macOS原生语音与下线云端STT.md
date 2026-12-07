# macOS 原生语音与下线云端 STT

2026-12-06 定。macOS 26+（Apple Silicon）接入与 iOS 相同的原生语音通话和端侧听写；全 PC 下线硅基流动及所有云端 STT 链路，Windows、Linux 与 macOS 26 以下版本等后续自研端侧 ASR。

## macOS 26+ 原生栈

`plugins/voice` 复用 `ios/Sources/` 里的识别、打断判轮、神经前端和播放逻辑，用 `#if os(iOS)` / `#if os(macOS)` 隔离 `AVAudioSession`、`UIKit` 与 iOS 探针；macOS 侧直接在 `AVAudioEngine` 上启用 `setVoiceProcessingEnabled(true)`，监听 `AVAudioEngineConfigurationChange` 与 `NSWorkspace.willSleepNotification`。CoreML 模型（Silero VAD v6、Smart Turn v3.2）随 `src-tauri/tauri.macos.conf.json` 打进应用 `Resources/voice-models/`。

macOS 26 API（`SpeechAnalyzer`、`SpeechTranscriber`、`AssetInventory`）挂 `@available(macOS 26.0, iOS 26.0, *)`，`src-tauri/build.rs` 弱链接 `Speech.framework`（`-Wl,-weak_framework,Speech`）并设 `-Wl,-rpath,/usr/lib/swift`，`minimumSystemVersion` 为 `14.0`。`plugins/voice/build.rs` 在目标平台为 `macos` 时调用 `xcrun swiftc` 将 `ios/Sources/` 与 `macos/MacVoiceBridge.swift` 编成静态库并经 C-ABI 接进 `plugins/voice/src/macos.rs`。`src-tauri/Cargo.toml` 在 macOS 上启用 `kokoro` 和 `moss-nano` 特性，`src-tauri/capabilities/macos.json` 授予 `voice:default`。

运行时能力探测：`voice_capability` 在 macOS 上检查 `@available(macOS 26.0, *)` 与 `SpeechTranscriber.isAvailable`。`src/platform/app/voice-capability.ts` 在 Android 和 macOS 启动时各问一次 `voice_capability`；macOS 26+ 返回 true 后解锁实时通话入口与设置页端上语音下载（`OnDeviceVoiceCard`），macOS 26 以下返回 false，界面不露语音入口。

## 桌面按住说话与设置

macOS 26+ 保留桌面原本的「键盘 + 圆形麦克风按钮」（`MicButton`），不改为 iOS 的全宽 `HoldToTalk` 条。`MicButton` 底层改接 `nativeDictation`（`start_dictation` / `stop_dictation` / `cancel_dictation` / `release_microphone`），松手后将设备端转写结果插入输入框供用户查看，不经过 LLM 润色，不自动发送。

设置 › 可选里删除 `VoiceInputCard`（STT API key、Model、Base URL）。`DictationLanguageCard` 由 `hasOnDeviceDictation()` 控制，在 iOS 与 macOS 26+ 上显示；`OnDeviceVoiceCard` 由 `hasNativeSpeech()` 控制，在 iOS、macOS 26+ 与满足门槛的 Android 上显示。

## 下线云端 STT 与桌面录音

删除 `src-tauri/src/voice.rs`（`cpal` + `hound`）、`src/ai/voice/stt.ts`、`src/ai/voice/config.ts`、`src/ai/voice/recorder.ts`、`src/ai/voice/cleanup.ts`、`src/reading/rehearsal/desktop-source.ts` 与 `src/reading/rehearsal/segmented-source.ts`。`credentials.json` 中的 `voiceStt` 归入 `RETIRED_KEYS`，由 `dropRetiredCredentials()` 清理；`settings.ts` 与 `device.ts` 移除 `sttApiBase` 和 `sttModel` 字段定义，旧文件里的字段按未知键忽略。

讲稿排练（`src/reading/rehearsal/transcript-source.ts`）只在 `hasOnDeviceDictation()` 为真时打开设备端听写，其余桌面主机返回 `null`（只记页不记字）。
