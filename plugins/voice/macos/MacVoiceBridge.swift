#if os(macOS)
import AVFoundation
import Foundation
import Speech

public typealias RpVoiceEventCb = @convention(c) (UnsafePointer<CChar>, UnsafePointer<CChar>) -> Void
public typealias RpVoiceReplyCb = @convention(c) (UInt64, Bool, UnsafePointer<CChar>) -> Void

private struct EnqueueSpeechArgs: Decodable {
    let utterance: UInt64
    let index: Int
    let chars: Int
    let last: Bool
    let part: Int?
    let complete: Bool?
    let requestedMs: Double?
    let firstAudioMs: Double?
    let handedMs: Double?
    let sampleRate: Double
    let pcm: Data
}

private struct FinishSpeechArgs: Decodable {
    let utterance: UInt64
}

private struct StopSpeakingArgs: Decodable {
    let reason: String?
}

private struct SpeechVolumeArgs: Decodable {
    let value: Double
}

private struct ExcludeFromBackupArgs: Decodable {
    let path: String
}

private struct SpeechEventPayload: Encodable {
    let kind: String
    let value: Double
    let reason: String?
}

private final class MacVoiceBridge {
    static let shared = MacVoiceBridge()

    private let cbLock = NSLock()
    private var eventCb: RpVoiceEventCb?

    private let chainLock = NSLock()
    private var chain: Task<Void, Never> = Task {}

    private var runtimeStorage: AnyObject?
    private let runtimeLock = NSLock()

    private init() {
        SpeechOut.shared.setEmitter { [weak self] kind, value, reason in
            self?.emitEncodable("speech", SpeechEventPayload(kind: kind, value: value, reason: reason))
        }
        SpeechOut.shared.setPlayheadEmitter { [weak self] event in
            self?.emitEncodable("playhead", event)
        }
    }

    func setEventCallback(_ cb: RpVoiceEventCb) {
        cbLock.lock()
        eventCb = cb
        cbLock.unlock()
    }

    private func serial(_ body: @escaping () async -> Void) {
        chainLock.lock()
        let previous = chain
        chain = Task {
            await previous.value
            await body()
        }
        chainLock.unlock()
    }

    func emitJson(_ event: String, _ json: String) {
        cbLock.lock()
        let cb = eventCb
        cbLock.unlock()
        guard let cb = cb else { return }
        event.withCString { evPtr in
            json.withCString { jsonPtr in
                cb(evPtr, jsonPtr)
            }
        }
    }

    func emitEncodable<T: Encodable>(_ event: String, _ value: T) {
        let encoder = JSONEncoder()
        guard let data = try? encoder.encode(value),
            let json = String(data: data, encoding: .utf8)
        else { return }
        emitJson(event, json)
    }

    private func replyOk(_ reqId: UInt64, _ json: String, _ cb: RpVoiceReplyCb) {
        json.withCString { ptr in
            cb(reqId, true, ptr)
        }
    }

    private func replyEncodable<T: Encodable>(_ reqId: UInt64, _ value: T, _ cb: RpVoiceReplyCb) {
        let encoder = JSONEncoder()
        guard let data = try? encoder.encode(value),
            let json = String(data: data, encoding: .utf8)
        else {
            replyErr(reqId, "Failed to encode response.", cb)
            return
        }
        replyOk(reqId, json, cb)
    }

    private func replyErr(_ reqId: UInt64, _ message: String, _ cb: RpVoiceReplyCb) {
        message.withCString { ptr in
            cb(reqId, false, ptr)
        }
    }

    @available(macOS 26.0, *)
    private func runtime() -> MacVoiceRuntime {
        runtimeLock.lock()
        defer { runtimeLock.unlock() }
        if let existing = runtimeStorage as? MacVoiceRuntime {
            return existing
        }
        let created = MacVoiceRuntime { [weak self] event, payload in
            self?.emitEncodable(event, payload)
        }
        runtimeStorage = created
        return created
    }

    private static let unsupported26 = "On-device voice requires macOS 26 or later."

    func call(reqId: UInt64, method: String, argsData: Data, replyCb: RpVoiceReplyCb) {
        let decoder = JSONDecoder()

        switch method {
        case "set_speech_volume":
            guard let args = try? decoder.decode(SpeechVolumeArgs.self, from: argsData) else {
                replyErr(reqId, "That volume did not parse.", replyCb)
                return
            }
            SpeechOut.shared.setVolume(args.value)
            replyOk(reqId, "null", replyCb)

        case "exclude_from_backup":
            guard let args = try? decoder.decode(ExcludeFromBackupArgs.self, from: argsData) else {
                replyErr(reqId, "Could not parse exclude_from_backup arguments.", replyCb)
                return
            }
            do {
                var url = URL(fileURLWithPath: args.path, isDirectory: true)
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                try url.setResourceValues(values)
                replyOk(reqId, "null", replyCb)
            } catch {
                replyErr(
                    reqId,
                    "Could not keep that directory out of backups: \(error.localizedDescription)",
                    replyCb)
            }

        case "start_dictation":
            guard #available(macOS 26.0, *) else {
                replyErr(reqId, Self.unsupported26, replyCb)
                return
            }
            let args = try? decoder.decode(StartDictationArgs.self, from: argsData)
            let rt = runtime()
            serial { [weak self] in
                guard let self = self else {
                    replyCb(reqId, false, "Dictation is not available.")
                    return
                }
                do {
                    try await rt.startDictation(
                        locale: args?.locale,
                        contextualStrings: args?.contextualStrings ?? [],
                        captureAudio: args?.captureAudio ?? false,
                        onStarted: {
                            self.replyOk(reqId, "null", replyCb)
                        })
                } catch {
                    self.replyErr(reqId, DictationError.describe(error), replyCb)
                }
            }

        case "stop_dictation":
            guard #available(macOS 26.0, *) else {
                replyEncodable(reqId, StopDictationReply(transcript: "", audioWavBase64: nil), replyCb)
                return
            }
            let rt = runtime()
            serial { [weak self] in
                guard let self = self else {
                    replyCb(reqId, false, "Dictation is not available.")
                    return
                }
                do {
                    let reply = try await rt.stopDictation()
                    self.replyEncodable(reqId, reply, replyCb)
                } catch {
                    self.replyErr(reqId, DictationError.describe(error), replyCb)
                }
            }

        case "cancel_dictation":
            guard #available(macOS 26.0, *) else {
                replyOk(reqId, "null", replyCb)
                return
            }
            let rt = runtime()
            serial { [weak self] in
                await rt.cancelDictation()
                self?.replyOk(reqId, "null", replyCb)
            }

        case "release_microphone":
            guard #available(macOS 26.0, *) else {
                replyOk(reqId, "null", replyCb)
                return
            }
            let rt = runtime()
            serial { [weak self] in
                await rt.releaseMicrophone()
                self?.replyOk(reqId, "null", replyCb)
            }

        case "start_conversation":
            guard #available(macOS 26.0, *) else {
                replyErr(reqId, Self.unsupported26, replyCb)
                return
            }
            let args = try? decoder.decode(StartConversationArgs.self, from: argsData)
            let rt = runtime()
            serial { [weak self] in
                guard let self = self else {
                    replyCb(reqId, false, "The voice call is not available.")
                    return
                }
                do {
                    try await rt.startConversation(
                        locale: args?.locale,
                        contextualStrings: args?.contextualStrings ?? [],
                        captureAudio: args?.captureAudio ?? false,
                        allowBackground: args?.allowBackground ?? false,
                        onStarted: {
                            self.replyOk(reqId, "null", replyCb)
                        })
                } catch {
                    self.replyErr(reqId, DictationError.describe(error), replyCb)
                }
            }

        case "stop_conversation":
            guard #available(macOS 26.0, *) else {
                replyOk(reqId, "null", replyCb)
                return
            }
            let rt = runtime()
            serial { [weak self] in
                await rt.stopConversation()
                self?.replyOk(reqId, "null", replyCb)
            }

        case "enqueue_speech":
            guard #available(macOS 26.0, *) else {
                replyErr(reqId, Self.unsupported26, replyCb)
                return
            }
            let args: EnqueueSpeechArgs
            do {
                args = try decoder.decode(EnqueueSpeechArgs.self, from: argsData)
            } catch {
                replyErr(reqId, "That sentence did not parse: \(DictationError.describe(error))", replyCb)
                return
            }
            serial { [weak self] in
                guard let self = self else { return }
                do {
                    let ack = try SpeechOut.shared.enqueue(
                        pcm: args.pcm, sampleRate: args.sampleRate, chars: args.chars,
                        utterance: args.utterance, index: args.index, last: args.last,
                        part: args.part ?? 0, complete: args.complete ?? true,
                        marks: SpeechMarks(
                            requestedMs: args.requestedMs ?? 0,
                            firstAudioMs: args.firstAudioMs ?? 0,
                            handedMs: args.handedMs ?? 0))
                    self.replyEncodable(reqId, ack, replyCb)
                } catch {
                    self.replyErr(reqId, DictationError.describe(error), replyCb)
                }
            }

        case "finish_speech":
            guard #available(macOS 26.0, *) else {
                replyErr(reqId, Self.unsupported26, replyCb)
                return
            }
            let args: FinishSpeechArgs
            do {
                args = try decoder.decode(FinishSpeechArgs.self, from: argsData)
            } catch {
                replyErr(reqId, "That turn did not parse: \(DictationError.describe(error))", replyCb)
                return
            }
            serial { [weak self] in
                SpeechOut.shared.finish(utterance: args.utterance)
                self?.replyOk(reqId, "null", replyCb)
            }

        // Playback controls bypass `serial` because `SpeechOut.shared` owns its
        // own serial `DispatchQueue`. `enqueue_speech` and `finish_speech` stay
        // on `serial` so speaker acquisition never races microphone lifecycle.
        case "stop_speaking":
            let args = try? decoder.decode(StopSpeakingArgs.self, from: argsData)
            let reason = args?.reason ?? "interrupted"
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                let position = SpeechOut.shared.stop(reason: reason)
                self?.replyEncodable(reqId, position, replyCb)
            }

        case "pause_speaking":
            guard #available(macOS 26.0, *) else {
                replyEncodable(reqId, PauseResumeReply(ok: false), replyCb)
                return
            }
            let args = try? decoder.decode(PauseResumeArgs.self, from: argsData)
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                let ok = SpeechOut.shared.pause(utterance: args?.utterance)
                self?.replyEncodable(reqId, PauseResumeReply(ok: ok), replyCb)
            }

        case "resume_speaking":
            guard #available(macOS 26.0, *) else {
                replyEncodable(reqId, PauseResumeReply(ok: false), replyCb)
                return
            }
            let args = try? decoder.decode(PauseResumeArgs.self, from: argsData)
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                let ok = SpeechOut.shared.resume(utterance: args?.utterance)
                self?.replyEncodable(reqId, PauseResumeReply(ok: ok), replyCb)
            }

        case "speech_position":
            DispatchQueue.global(qos: .userInteractive).async { [weak self] in
                let position =
                    SpeechOut.shared.position()
                    ?? SpeechPosition(
                        speaking: false, utterance: 0, index: -1, charOffset: 0, playedMs: 0)
                self?.replyEncodable(reqId, position, replyCb)
            }

        case "set_now_playing":
            replyOk(reqId, "null", replyCb)

        default:
            replyErr(reqId, "Unknown macOS voice command: \(method)", replyCb)
        }
    }
}

@available(macOS 26.0, *)
private final class MacVoiceRuntime {
    private var run: DictationRun?
    private var conversation: ConversationRun?
    private let runLock = NSLock()
    private let emit: (String, AnyEncodable) -> Void

    init(emit: @escaping (String, AnyEncodable) -> Void) {
        self.emit = emit
    }

    func startDictation(
        locale: String?,
        contextualStrings: [String],
        captureAudio: Bool,
        onStarted: () -> Void
    ) async throws {
        if let call = takeConversation() {
            if call.isLive {
                setConversation(call)
                throw DictationError("A voice call is in progress. End it before holding to talk.")
            }
            await call.stop(reason: "released")
        }

        if let previous = takeRun() {
            NSLog("RP-DICT start while a run was live; stopping the old one")
            await previous.stop(finalize: false)
        }

        let run = DictationRun(captureAudio: captureAudio) { [weak self] payload in
            self?.emit("dictation", AnyEncodable(payload))
        }
        do {
            try await run.start(locale: locale, contextualStrings: contextualStrings)
        } catch {
            await run.stop(finalize: false)
            emit("dictation", AnyEncodable(DictationTimingEvent(timing: run.timingReport())))
            throw error
        }
        setRun(run)
        onStarted()
        run.beginEmitting()
    }

    func stopDictation() async throws -> StopDictationReply {
        guard let run = takeRun() else {
            return StopDictationReply(transcript: "", audioWavBase64: nil)
        }
        run.endEmitting()
        let audioWavBase64 = await run.stop(returnAudio: true)
        emit("dictation", AnyEncodable(DictationTimingEvent(timing: run.timingReport())))

        let transcript = run.transcript()
        if transcript.isEmpty, let failure = run.failureMessage() {
            throw DictationError(failure)
        }
        NSLog("RP-DICT stop transcript=%d chars", transcript.count)
        return StopDictationReply(transcript: transcript, audioWavBase64: audioWavBase64)
    }

    func cancelDictation() async {
        guard let run = takeRun() else { return }
        run.endEmitting()
        await run.stop(finalize: false)
        emit("dictation", AnyEncodable(DictationTimingEvent(timing: run.timingReport())))
    }

    func releaseMicrophone() async {
        if let previous = takeRun() {
            NSLog("RP-DICT voice mode ended with a run still live; stopping it")
            await previous.stop(finalize: false)
        }
        if let call = takeConversation() {
            if call.isLive {
                setConversation(call)
                NSLog("RP-CALL voice mode ended under a live call; leaving the call up")
                return
            }
            await call.stop(reason: "released")
        }
        _ = SpeechOut.shared.stop(reason: "released")
        AudioFront.shared.close()
    }

    func startConversation(
        locale: String?,
        contextualStrings: [String],
        captureAudio: Bool,
        allowBackground: Bool = false,
        onStarted: () -> Void
    ) async throws {
        if hasRun() {
            throw DictationError(
                "Hold-to-talk is in progress. Let go of the button before starting a call.")
        }
        if let previous = takeConversation() {
            NSLog("RP-CALL start while a call was live; stopping the old one")
            await previous.stop(reason: "released")
        }

        let call = ConversationRun(
            captureAudio: captureAudio, allowBackground: allowBackground
        ) { [weak self] event in
            self?.emit("conversation", AnyEncodable(event))
        }
        do {
            try await call.start(locale: locale, contextualStrings: contextualStrings)
        } catch {
            await call.stop(reason: "failed")
            throw error
        }
        setConversation(call)
        onStarted()
        call.beginEmitting()
    }

    func stopConversation() async {
        guard let call = takeConversation() else { return }
        await call.stop(reason: "closed")
    }

    private func setRun(_ value: DictationRun?) {
        runLock.lock()
        run = value
        runLock.unlock()
    }

    private func takeRun() -> DictationRun? {
        runLock.lock()
        defer { runLock.unlock() }
        let current = run
        run = nil
        return current
    }

    private func hasRun() -> Bool {
        runLock.lock()
        defer { runLock.unlock() }
        return run != nil
    }

    private func setConversation(_ value: ConversationRun?) {
        runLock.lock()
        conversation = value
        runLock.unlock()
    }

    private func takeConversation() -> ConversationRun? {
        runLock.lock()
        defer { runLock.unlock() }
        let current = conversation
        conversation = nil
        return current
    }
}

private struct AnyEncodable: Encodable {
    private let _encode: (Encoder) throws -> Void

    init<T: Encodable>(_ value: T) {
        self._encode = value.encode
    }

    func encode(to encoder: Encoder) throws {
        try _encode(encoder)
    }
}

@_cdecl("rp_voice_set_event_callback")
public func rpVoiceSetEventCallback(_ cb: RpVoiceEventCb) {
    MacVoiceBridge.shared.setEventCallback(cb)
}

@_cdecl("rp_voice_capability")
public func rpVoiceCapability() -> Bool {
    if #available(macOS 26.0, *) {
        return SpeechTranscriber.isAvailable
    }
    return false
}

@_cdecl("rp_voice_call")
public func rpVoiceCall(
    _ reqId: UInt64,
    _ methodPtr: UnsafePointer<CChar>,
    _ argsPtr: UnsafePointer<CChar>,
    _ replyCb: RpVoiceReplyCb
) {
    let method = String(cString: methodPtr)
    let argsStr = String(cString: argsPtr)
    let argsData = argsStr.data(using: .utf8) ?? Data()
    MacVoiceBridge.shared.call(reqId: reqId, method: method, argsData: argsData, replyCb: replyCb)
}
#endif
