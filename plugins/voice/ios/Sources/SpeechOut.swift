// The mouth. One AVAudioPlayerNode on the engine AudioFront already keeps for
// the microphone, fed one sentence at a time, with a book of what was queued so
// that an interruption can say which sentence and which character it landed on.
//
// Three rules the rest of the file exists to keep, all of them learned from
// AVAudioPlayerNode's own header and from what the queue's timeline does when
// nobody is looking:
//
// 1. A drained queue is a `stop()`. `scheduleBuffer` with no `when` splices
//    buffers end to end, so a running frame total is exactly the position in the
//    speech — but only while something is playing. The player's timeline keeps
//    advancing through the trailing silence after the last sentence and through
//    a gap where the next sentence has not arrived, and both would be counted as
//    speech. Stopping on drain and starting the count again on the next
//    `play()` is the only thing that keeps the book honest. It covers the turn
//    ending (the `last` sentence has been played) and the turn starving (it has
//    not) with the same mechanism; only the record afterwards tells them apart.
//
//    The exception is a sentence still arriving. Rust hands a sentence over in
//    pieces as the vendor streams it, and running out between two pieces of
//    one sentence is not the turn starving: stopping there would end the
//    `speaking` state and open a fresh immunity window on the next piece. The
//    node keeps playing through that gap, and the next piece is scheduled at
//    an explicit time with the gap written into the book, so the count stays
//    the node's own timeline.
//
// 2. Nothing touches the player while the engine is not running.
//    `-[AVAudioPlayerNode play]` asserts `required condition is false:
//    _engine->IsRunning()`, which is an Objective-C exception that Swift `try`
//    does not catch and that kills the process.
//
// 3. An interruption is `stop()`, never `reset()`. `reset()` promises nothing
//    about buffers already scheduled.
//
// Completion handlers arrive on an audio-adjacent thread, and Apple's header
// says calling back into the player from inside one can deadlock. Every handler
// here does one thing: post a message to this file's serial queue.

import AVFoundation
import Foundation

/// What `enqueue_speech` answers with. Rust reads `dropped` and `busy` to know
/// whether the turn is over or has not started yet, and the rest is measurement.
struct SpeechAck: Encodable {
    /// True when this sentence was thrown away rather than queued: it is not the
    /// turn being played.
    let dropped: Bool
    /// Which way round that was, and only meaningful when `dropped`. True when
    /// this sentence's turn is ahead of the one being played: the player is
    /// finishing an earlier turn's tail, `queuedMs` is how much of it is left,
    /// and the same sentence is taken once it runs out. False is the permanent
    /// one — the turn is behind what is playing and will never be spoken.
    let busy: Bool
    /// How much speech is queued ahead of the listener, this sentence included.
    /// Ahead of the listener and not the whole queue: it is the only number the
    /// relay's admission gate reads, and a running total would sit above the
    /// gate for the rest of the turn and starve the player.
    let queuedMs: Double
    /// Where this sentence starts on the current player timeline.
    let startMs: Double
}

/// When a sentence passed the Rust stages, in `SpeechOut.monoMs` milliseconds.
struct SpeechMarks {
    let requestedMs: Double
    let firstAudioMs: Double
    let handedMs: Double
    static let none = SpeechMarks(requestedMs: 0, firstAudioMs: 0, handedMs: 0)
}

/// Where the voice is. Answered by `stop_speaking` and by `position`.
struct SpeechPosition: Encodable {
    let speaking: Bool
    let utterance: UInt64
    let index: Int
    /// Characters into that sentence, linearly interpolated (SpeechClock).
    let charOffset: Int
    let playedMs: Double
}

/// What the turn detector decided about one microphone buffer, after the
/// player has already acted on it. Handed to the conversation run on this
/// file's own queue; the run must not call back into `SpeechOut` synchronously
/// from inside it.
struct TurnVerdict {
    let event: VoiceTurnEvent
    /// Where the voice was cut, for a `.stop` that found something playing.
    /// Nil for the other three and for a `.stop` into silence. Read before the
    /// player was stopped, on the same queue turn, so it is the position at the
    /// instant the audio actually stopped — the authority docs/33 names.
    let cut: SpeechPosition?
    /// The caller's own stamp on the buffer this verdict came from, handed back
    /// unread. The run stamps buffers in the analyzer's audio time so a
    /// recogniser result's range can be matched against a turn's window.
    let audioMs: Double
    /// For a `.stop`: the token `userTurnEnded(_:)` has to hand back to lift
    /// the refusal of new turns this stop began. Zero otherwise.
    let refusal: UInt64
    /// The machine's own stamp on the step that announced this. For a
    /// `.pause`, the token `completeTurn(pausedAtMs:atMs:)` hands back.
    let atMs: Double
    /// For an `.end`: Smart Turn ended it, not the hangover.
    let completed: Bool
    /// The microphone window is clear of companion playback.
    let audioCaptureAllowed: Bool
    /// Last frame that counted as voice in this turn, on the audio timeline.
    let lastVoiceAudioMs: Double?
}

/// One sentence's row in the measurement record. Written on the completion
/// handler, read by the bench.
struct SpeechSentenceRow: Encodable {
    let index: Int
    let chars: Int
    let bytes: Int
    let frames: Int
    let startFrame: Int
    /// Player frames at the moment this sentence's audio had left the node,
    /// against the frame the book says it ends on. The difference is the whole
    /// output latency, and it is the number E2 is about.
    let completionFrame: Int
    let latencyMs: Double
    let enqueuedAtMs: Double
    let completedAtMs: Double
}

/// Everything one run of the bench measured. Not a shipping surface.
struct SpeechReport: Encodable {
    let label: String
    let sentences: [SpeechSentenceRow]
    /// Every level sample this run produced, in dBFS before the mapping. The
    /// mapped values went to the webview as events; these are what a window is
    /// refitted against.
    let levelDb: [Double]
    let levelIntervalMs: [Double]
    /// Frames in the first tap buffer. `bufferSize` is a request, not a contract
    /// (docs/pitfall/161).
    let firstTapFrames: Int
    let tapBuffers: Int
    let underruns: Int
    let stops: [String]
    let outputPresentationLatencyMs: Double
    let sessionOutputLatencyMs: Double
    let ioBufferDurationMs: Double
    let outputVolume: Double
    let sessionSampleRate: Double
    let outputRoute: String
    let playbackFormat: String
    let capturedFrames: Int
    let capturePath: String?
    /// Why the voice never started, when it never started.
    let error: String?
}

final class SpeechOut {
    static let shared = SpeechOut()

    /// 24 kHz mono float32, deinterleaved: what Core Audio calls its standard
    /// format and what every vendor in docs/research/TTS供应商横评.md returns. A sentence that arrives
    /// at any other rate is refused rather than resampled — a resampler here
    /// would hide a vendor change that the account in SpeechClock depends on.
    static let sampleRate: Double = 24000
    static let playbackFormat = AVAudioFormat(
        commonFormat: .pcmFormatFloat32, sampleRate: SpeechOut.sampleRate, channels: 1,
        interleaved: false)!
    private var playbackFormat: AVAudioFormat { SpeechOut.playbackFormat }

    /// Every call that touches the player is on this queue, including the ones
    /// that arrive as completion handlers.
    private let queue = DispatchQueue(label: "com.readingpartner.voice.speech")

    private let teardownLock = NSLock()
    private var tornDownPlayers = Set<ObjectIdentifier>()

    private var player: AVAudioPlayerNode?
    private var speaking = false
    private var remotePaused = false
    /// Monotonic token invalidating queued async `pauseSpeakerEngineForRemote`
    /// calls whenever playback resumes, restarts, stops, or is lost. Leaf lock
    /// only — never held across AudioFront or queue calls.
    private let pauseTokenLock = NSLock()
    private var pauseToken: UInt64 = 0
    private var utterance: UInt64 = 0
    /// Bumped before every `stop()`. `stop()` calls the completion handler of
    /// every buffer it discards, and the handler cannot tell "played" from
    /// "thrown away" on its own; a handler whose generation is stale is one of
    /// the thrown-away ones.
    private var generation: UInt64 = 0
    private var pending = 0
    private var sawLast = false
    /// The sentence whose pieces are still arriving: some of it is queued and
    /// its `complete` piece is not. Running dry while this is set is a wait
    /// inside a sentence, and the player keeps going through it (rule 1's
    /// exception, below).
    private var openIndex: Int?
    /// When the queue ran dry inside `openIndex`, for the mark that says how
    /// long the listener heard nothing.
    private var dryAtMs: Double?
    private var clock = SpeechClock()
    private var startedAt: CFAbsoluteTime = 0

    /// The turn detector this call is driving, when there is one.
    ///
    /// Set by `setConversation` for the life of a full-duplex call and nil
    /// otherwise. It lives here rather than in the run because three of its
    /// four verdicts are player operations — a duck is a volume change, a stop
    /// is `stopLocked`, a resume is the volume back — and the immunity window it
    /// keeps is measured from two moments only the player knows: `beginLocked`
    /// opens it, `finishLocked` closes it (docs/33, VoiceTurn's `immunityMs`).
    /// One owner, one queue, no lock and no atomics: the tap hands its number
    /// in through `stepTurn`, and everything that touches the machine runs
    /// here in order. Touched on `queue` like every other field here.
    private var turn: VoiceTurn?
    private var conversationID: UUID?
    /// Where the detector's verdicts go, and where the end of a turn's playback
    /// goes. Both called on `queue`.
    private var onVerdict: ((TurnVerdict) -> Void)?
    private var onSpoken: ((UInt64, String) -> Void)?
    private var onPlayhead: ((PlayheadEvent) -> Void)?
    private var sentenceStartFrame: [Int: Int] = [:]
    private var sentenceFrames: [Int: Int] = [:]
    /// One sentence's envelope, handed over as it is queued: the turn, the
    /// sentence's index, how long until the listener hears its first sample,
    /// and the 0..1 values themselves.
    private var onEnvelope: ((UInt64, Int, Double, [Double]) -> Void)?
    /// The two volumes a call switches between. `set_speech_volume` writes
    /// whichever one the call is in — the webview sends its duck value on the
    /// duck event and its full value on the resume, so the values train
    /// themselves — and the native side applies them first, at the verdict,
    /// without waiting for the round trip. Defaults match
    /// DEFAULT_VOICE_SESSION in src/soul/voice/voice-session.ts.
    private var fullVolume: Float = 1
    private var duckVolume: Float = 0.25
    private var ducked = false
    /// The last turn a barge-in cut. The relay keeps synthesising that turn's
    /// sentences until the webview's `speak_stop` reaches it, a round trip
    /// behind the cut, and a sentence of the cut turn arriving at a stopped
    /// player would otherwise start it again (`!speaking` path in `enqueue`).
    /// Refusing it with `dropped, !busy` is the answer that says the turn is
    /// over, which is what winds the relay up.
    private var cutUtterance: UInt64?
    /// Between a `.stop` and the end of the user's turn, a turn the player has
    /// not seen yet is one that was opened before the user spoke — the answer
    /// to the previous turn, still being synthesised while the user was
    /// talking over the thinking — and its first sentence would start the
    /// player in the middle of the user's turn. Refused, and remembered as cut,
    /// until the run says the turn is over; the answer to *this* turn is only
    /// asked for after that. Counted rather than a flag so that a stop that
    /// settles the previous turn on its way in is not un-refused by that
    /// settling.
    private var refusal: UInt64 = 0
    private var refusingSince: UInt64 = 0
    /// When the tap last stepped the detector, and the audio stamp it carried.
    /// The timer below drives time when the tap has gone quiet.
    private var lastStepMs: Double = 0
    private var lastAudioMs: Double = 0
    private var lastStepHadAudio = false
    private var lastVoiceAudioMs: Double?
    /// Playback at any point from the duck through the end makes the entire
    /// capture uncertain. The normal transcript and barge-in still proceed.
    private var audioCaptureAllowed = false
    private var playbackEndedMs = -Double.infinity
    private var clockTimer: DispatchSourceTimer?
    /// True while a verdict's own `stopLocked` runs, so that `finishLocked`
    /// holds the `spoken` back: the webview has to hear `speech-stop` before
    /// the end of the playback, or it files the reply as said in full. The
    /// verdict sends both, in that order.
    private var cutting = false

    // Measurement, bench only. Cleared on every `play()`.
    private var label = ""
    private var rows: [SpeechSentenceRow] = []
    private var levelDb: [Double] = []
    private var levelAt: [Double] = []
    private var lastLevelAt: CFAbsoluteTime = 0
    private var firstTapFrames = 0
    private var tapBuffers = 0
    private var underruns = 0
    private var stops: [String] = []
    /// The last thing that went wrong on the way to speaking, kept because a
    /// failure before the first sentence is queued is otherwise invisible to
    /// anything but the system log — the run never starts, so it never says it
    /// has stopped, and a harness waiting on that waits out its whole timeout
    /// with nothing to report. Measured: on a simulator, where the input node
    /// reports 0 Hz and the shared stack cannot be built at all.
    private var lastError: String?

    /// Where events leave for the webview. Injected by VoicePlugin so this file
    /// knows nothing about Tauri.
    private var emitter: ((String, Double, String?) -> Void)?

    // MARK: - Level

    /// Linear RMS mapped to 0..1 across this window, for the orb.
    ///
    /// Measured on the twelve-sentence mimo fixture, 745 windows of 100 ms:
    /// p10 -32.6, p50 -18.9, p90 -14.4 and a loudest window of -10.4 dBFS, with
    /// the pauses inside a sentence falling to -35..-50. Through this window
    /// that is p10 0.24, p50 0.68, p90 0.82 and a peak of 0.93.
    ///
    /// Not the -50/-10 of DictationRun: that window is fitted to a human voice
    /// arriving through the voice-processing unit's automatic gain, which is
    /// worth 18 dB on near speech. This is a file whose level the vendor set.
    private static let quietDb: Double = -40
    private static let loudDb: Double = -9
    /// 2400 frames at 24 kHz is 100 ms, the smallest the header allows, and the
    /// same 10 Hz the dictation meter already runs at.
    private static let tapFrames: AVAudioFrameCount = 2400

    /// dBFS to the 0..1 the webview draws. One function for the output bus's
    /// 100 ms meter and for the per-sentence envelope, so the two never drift
    /// apart: an envelope fitted to a different window would not be the same
    /// signal the orb was tuned against.
    static func mapLevel(db: Double) -> Double {
        max(0, min(1, (db - quietDb) / (loudDb - quietDb)))
    }

    static func levelDb(rms: Double) -> Double {
        rms > 0 ? 20 * log10(rms) : -160.0
    }

    // MARK: - The envelope

    /// The window the sentence's own envelope is measured over (docs/45): 600
    /// frames at 24 kHz is 25 ms, so a sentence arrives as 40 numbers a second.
    ///
    /// Not a second tap on the player. The whole sentence's PCM is in `enqueue`
    /// already and the conversion loop already reads every sample, so the
    /// envelope costs one multiply-add per frame and one event per sentence —
    /// a few dozen crossings for a twenty-minute call, against the ten a second
    /// a per-frame push would cost.
    static let envelopeFrames = 600
    static let envelopeWindowMs: Double = 1000 * Double(envelopeFrames) / sampleRate

    // MARK: - Capture

    #if DEBUG
        /// A bench run's own copy of what the player put out, so that the twelve
        /// sentences can be compared with their sources sample by sample on a
        /// machine rather than by ear. Preallocated: the tap runs on the audio
        /// thread and an allocation there would show up in the very seam it is
        /// there to measure.
        private var capture: UnsafeMutablePointer<Int16>?
        private var captureCapacity = 0
        private var captureCount = 0
        private var capturePath: String?
    #endif

    private init() {}

    func setPlayheadEmitter(_ cb: @escaping (PlayheadEvent) -> Void) {
        queue.sync {
            onPlayhead = cb
        }
    }

    func setEmitter(_ emitter: @escaping (String, Double, String?) -> Void) {
        queue.async { self.emitter = emitter }
    }

    // MARK: - The queue

    /// Puts one sentence on the back of the queue and starts the player if it is
    /// not already going.
    ///
    /// Synchronous on the caller's thread, run on the serial queue: the answer
    /// carries the trim and the queue depth, and Rust wants both before it
    /// decides whether to keep synthesising ahead.
    func enqueue(
        pcm: Data, sampleRate: Double, chars: Int, utterance: UInt64, index: Int, last: Bool,
        part: Int = 0, complete: Bool = true, marks: SpeechMarks = .none
    ) throws -> SpeechAck {
        try queue.sync {
            guard sampleRate == SpeechOut.sampleRate else {
                throw DictationError(
                    "This voice speaks at \(Int(sampleRate)) Hz and the player is wired for "
                        + "\(Int(SpeechOut.sampleRate)) Hz.")
            }
            // A sentence that is not this player's turn. Answering rather than
            // throwing: the vendor was mid-sentence when the user interrupted,
            // and that is not an error on anybody's part.
            if let cut = cutUtterance, utterance <= cut {
                return SpeechAck(dropped: true, busy: false, queuedMs: 0, startMs: 0)
            }
            if refusingSince != 0, utterance > self.utterance {
                cutUtterance = utterance
                NSLog("RP-SPEECH refused turn %llu: the user has the floor", utterance)
                return SpeechAck(dropped: true, busy: false, queuedMs: 0, startMs: 0)
            }
            if speaking && utterance > self.utterance {
                // Ahead of what is playing: a turn opened over the tail of the
                // one before it. Nothing is wrong with the sentence and it is
                // not refused for good — the tail is what it is waiting on, so
                // the answer says how much of that is left.
                return SpeechAck(
                    dropped: true, busy: true,
                    queuedMs: Double(max(0, clock.queuedFrames - playedFrameLocked()))
                        / SpeechOut.sampleRate * 1000,
                    startMs: 0)
            }
            if speaking && utterance < self.utterance {
                return SpeechAck(dropped: true, busy: false, queuedMs: 0, startMs: 0)
            }
            if !speaking && utterance < self.utterance {
                return SpeechAck(dropped: true, busy: false, queuedMs: 0, startMs: 0)
            }
            // The rest of a sentence whose start is no longer playing: the turn
            // was stopped under it, and this piece is over with it.
            if !speaking && part > 0 {
                return SpeechAck(dropped: true, busy: false, queuedMs: 0, startMs: 0)
            }

            let node = try attachedPlayer()
            let bytes = pcm.count
            // Every byte is played. The silence at both ends was cut in Rust
            // (src/tts/trim.rs) and the pause that follows the sentence is
            // already on the end of what arrives here.
            let frames = bytes / 2
            guard frames > 0 else {
                throw DictationError("That sentence arrived with no audio in it.")
            }

            guard
                let buffer = AVAudioPCMBuffer(
                    pcmFormat: playbackFormat, frameCapacity: AVAudioFrameCount(frames)),
                let channel = buffer.floatChannelData?[0]
            else {
                throw DictationError("The player could not take that sentence.")
            }
            buffer.frameLength = AVAudioFrameCount(frames)
            // The sentence's shape, measured on the way past. The loop below has
            // to touch every sample anyway; squaring it as it goes is what makes
            // a second tap unnecessary.
            var envelope: [Double] = []
            envelope.reserveCapacity(frames / SpeechOut.envelopeFrames + 1)
            pcm.withUnsafeBytes { raw in
                guard let base = raw.baseAddress else { return }
                // Little-endian 16-bit is this architecture's own order, so
                // the pointer is a view rather than a copy.
                let samples = base.assumingMemoryBound(to: Int16.self)
                var windowSum = 0.0
                var windowFrames = 0
                for i in 0..<frames {
                    let v = Float(samples[i]) / 32768.0
                    channel[i] = v
                    windowSum += Double(v) * Double(v)
                    windowFrames += 1
                    if windowFrames == SpeechOut.envelopeFrames {
                        envelope.append(
                            SpeechOut.mapLevel(
                                db: SpeechOut.levelDb(
                                    rms: (windowSum / Double(windowFrames)).squareRoot())))
                        windowSum = 0
                        windowFrames = 0
                    }
                }
                // The last window is short. Kept rather than dropped: the tail
                // of a sentence is the pause that follows it, and a mouth that
                // closed 24 ms early would be closing on the last syllable.
                if windowFrames > 0 {
                    envelope.append(
                        SpeechOut.mapLevel(
                            db: SpeechOut.levelDb(
                                rms: (windowSum / Double(windowFrames)).squareRoot())))
                }
            }

            // A queue that has already run dry under a turn still speaking: the
            // gap inside a sentence (rule 1), or the moment between a sentence
            // ending and the drain check below stopping the turn. The piece
            // goes at an explicit time far enough ahead of the render that it
            // cannot land in the past, and the gap goes in the book.
            var when: AVAudioTime? = nil
            var gapFrames = 0
            if speaking, let rendered = renderedFrameLocked() {
                #if os(iOS)
                    let io = Int(AVAudioSession.sharedInstance().ioBufferDuration * SpeechOut.sampleRate)
                #else
                    let io = Int(0.02 * SpeechOut.sampleRate)
                #endif
                if rendered + io >= clock.queuedFrames {
                    let at = max(clock.queuedFrames, rendered + max(1200, 2 * io))
                    gapFrames = at - clock.queuedFrames
                    when = AVAudioTime(
                        sampleTime: AVAudioFramePosition(at), atRate: SpeechOut.sampleRate)
                }
            }

            if !speaking {
                guard let engine = try AudioFront.shared.speakerEngine() else {
                    throw DictationError("The player has no engine to speak through.")
                }
                guard engine.isRunning else {
                    throw DictationError(
                        "The audio engine is not running, so the player was not started.")
                }
                beginLocked(utterance: utterance)
                // Four rounds have aborted on the next line with `player started
                // when in a disconnected state`, and always on the one leg that
                // tears the stack down before rebuilding it. The node is freshly
                // attached and connected by then, so the question is what the
                // graph actually looks like at this instant — three answers that
                // a stack trace cannot separate: the connect never took, it took
                // and something later undid it, or the node hangs off a mixer
                // that is itself connected to nothing.
                //
                // Nothing here reads `engine.inputNode`. The bench's stack has
                // never read it, and the first read on a running engine stops
                // the engine without a notification: this line once silenced
                // every greeting on the bench (docs/pitfall/612).
                #if DEBUG
                    let nodeOut = engine.outputConnectionPoints(for: node, outputBus: 0)
                    let mixerOut = engine.outputConnectionPoints(
                        for: engine.mainMixerNode, outputBus: 0)
                    #if os(iOS)
                        let sessionRate = Int(AVAudioSession.sharedInstance().sampleRate)
                    #else
                        let sessionRate = Int(engine.outputNode.outputFormat(forBus: 0).sampleRate)
                    #endif
                    NSLog(
                        "RP-SPEECH graph attached=%d nodeOut=%d mixerOut=%d running=%d "
                            + "nodeFmt=%@ mixerFmt=%@ outIn=%@ outHw=%@ rate=%d",
                        engine.attachedNodes.contains(node) ? 1 : 0,
                        nodeOut.count,
                        mixerOut.count,
                        engine.isRunning ? 1 : 0,
                        describeFormat(node.outputFormat(forBus: 0)),
                        describeFormat(engine.mainMixerNode.outputFormat(forBus: 0)),
                        describeFormat(engine.outputNode.inputFormat(forBus: 0)),
                        describeFormat(engine.outputNode.outputFormat(forBus: 0)),
                        sessionRate)
                #endif
                node.play()
            }

            clock.pad(frames: gapFrames)
            let continuing = openIndex == index
            let startFrame =
                continuing
                ? clock.extend(frames: frames)
                : clock.append(index: index, chars: chars, frames: frames)
            openIndex = complete ? nil : index
            pending += 1
            if last && complete { sawLast = true }
            if let dryAt = dryAtMs {
                NSLog(
                    "RP-TTS resumed utt=%llu idx=%d part=%d silentMs=%.1f gapFrames=%d",
                    utterance, index, part, SpeechOut.monoMs() - dryAt, gapFrames)
                VoiceHarness.shared.log(
                    "tts-resumed",
                    [
                        "utterance": utterance, "index": index, "part": part,
                        "silentMs": SpeechOut.monoMs() - dryAt, "gapFrames": gapFrames,
                    ])
                dryAtMs = nil
            }
            let scheduledGeneration = generation
            let enqueuedAt = (CFAbsoluteTimeGetCurrent() - startedAt) * 1000
            let chars_ = chars
            let bytes_ = bytes

            let utterance_ = utterance
            let handler: AVAudioPlayerNodeCompletionHandler = { [weak self] _ in
                self?.queue.async {
                    self?.completed(
                        generation: scheduledGeneration, index: index, chars: chars_,
                        bytes: bytes_, frames: frames, startFrame: startFrame,
                        enqueuedAtMs: enqueuedAt, complete: complete)
                    if complete {
                        NSLog(
                            "RP-TTS played utt=%llu idx=%d at=%.1f", utterance_, index,
                            SpeechOut.monoMs())
                        VoiceHarness.shared.log(
                            "tts-played", ["utterance": utterance_, "index": index])
                    }
                }
            }
            if let when = when {
                node.scheduleBuffer(
                    buffer, at: when, options: [], completionCallbackType: .dataPlayedBack,
                    completionHandler: handler)
            } else {
                node.scheduleBuffer(
                    buffer, completionCallbackType: .dataPlayedBack, completionHandler: handler)
            }

            // The per-sentence marks (docs/136, 一期): request, first bytes and
            // hand-over from Rust, and here the moment the first piece went on
            // the node and how long until the listener hears it. One clock on
            // both sides, CLOCK_UPTIME_RAW.
            if part == 0 {
                let startsIn =
                    Double(max(0, startFrame - playedFrameLocked())) / SpeechOut.sampleRate * 1000
                NSLog(
                    "RP-TTS first utt=%llu idx=%d chars=%d req=%.1f firstAudio=%.1f handed=%.1f "
                        + "scheduled=%.1f startsInMs=%.1f",
                    utterance, index, chars, marks.requestedMs, marks.firstAudioMs, marks.handedMs,
                    SpeechOut.monoMs(), startsIn)
                VoiceHarness.shared.log(
                    "tts-first",
                    [
                        "utterance": utterance, "index": index, "chars": chars,
                        "req": marks.requestedMs, "firstAudio": marks.firstAudioMs,
                        "handed": marks.handedMs, "startsInMs": startsIn,
                    ])
            }

            if part == 0 {
                sentenceStartFrame[index] = startFrame
                sentenceFrames[index] = frames
            } else {
                let firstFrame = sentenceStartFrame[index] ?? startFrame
                sentenceFrames[index] = max(
                    sentenceFrames[index] ?? 0, (startFrame + frames) - firstFrame)
            }
            if part == 0 || complete {
                let firstFrame = sentenceStartFrame[index] ?? startFrame
                let startsInMs =
                    Double(firstFrame - playedFrameLocked()) / SpeechOut.sampleRate * 1000
                let durationMs =
                    Double(sentenceFrames[index] ?? frames) / SpeechOut.sampleRate * 1000
                onPlayhead?(
                    PlayheadEvent.scheduled(
                        utterance: utterance, index: index, startsInMs: startsInMs,
                        durationMs: durationMs, complete: complete))
            }

            // Ahead of the listener and not ahead of the node: `playedFrameLocked`
            // already subtracts the output latency, so this is how long until the
            // first sample of this sentence is actually heard. A relative delay
            // rather than a timestamp, so nothing has to reconcile the host clock
            // with `performance.now()` — the webview stamps the event's arrival
            // and counts from there, and the only error left is the event hop.
            if let onEnvelope = onEnvelope, !envelope.isEmpty {
                let startsInMs =
                    Double(max(0, startFrame - playedFrameLocked())) / SpeechOut.sampleRate * 1000
                onEnvelope(utterance, index, startsInMs, envelope)
            }

            return SpeechAck(
                dropped: false,
                busy: false,
                queuedMs: Double(max(0, clock.queuedFrames - playedFrameLocked())) / sampleRate
                    * 1000,
                startMs: Double(startFrame) / sampleRate * 1000)
        }
    }

    /// This turn has no more sentences.
    ///
    /// `last` on the audio is what normally says so, and it is the one to
    /// prefer: it arrives with the sentence rather than a round trip behind it.
    /// A turn whose final sentence never came back from the vendor has no audio
    /// left to carry the flag, and without this the queue running out would read
    /// as a turn that starved — `underrun` rather than `done`, on the one event
    /// anything waiting for a turn to be over can wait on.
    ///
    /// Silent about a turn that is not the one playing: a call about a turn the
    /// player has already left must not end the turn that replaced it. Silent
    /// too when the queue has already run out and this arrived behind it, which
    /// is the case `last` on the audio is there to win.
    func finish(utterance: UInt64) {
        queue.sync {
            guard speaking, utterance == self.utterance else { return }
            sawLast = true
        }
    }

    /// Cut the voice off. Reads the position first, because `stop()` resets the
    /// player's timeline and there is no reading it afterwards.
    @discardableResult
    func stop(reason: String) -> SpeechPosition {
        queue.sync { stopLocked(reason: reason) }
    }

    /// Where the voice is right now, or nil when it is not speaking.
    func position() -> SpeechPosition? {
        queue.sync {
            guard speaking else { return nil }
            return positionLocked()
        }
    }

    func report() -> SpeechReport {
        queue.sync { reportLocked() }
    }

    /// AudioFront took the stack apart — an interruption, a route that went
    /// away, the app leaving the screen. The queue goes; nothing is replayed and
    /// nothing resumes. What comes after an interruption is a new turn
    /// (docs/33).
    func lost(forNode node: AVAudioPlayerNode? = nil, cutActiveUtterance: Bool = false) {
        queue.async {
            if let node = node, self.player !== node {
                return
            }
            guard self.speaking || self.player != nil else { return }
            // The node is not touched on the way out. It is no longer detached
            // by the time this runs — teardown stopped detaching anything
            // (docs/pitfall/199) — but it belongs to an engine that has been
            // dropped, and the only safe thing to do with such a pointer is let
            // go of it.
            self.generation &+= 1
            if (cutActiveUtterance || self.speaking), self.utterance > 0 {
                self.cutUtterance = max(self.cutUtterance ?? 0, self.utterance)
            }
            self.remotePaused = false
            _ = self.bumpPauseToken()
            self.player = nil
            self.pending = 0
            self.stops.append("lost")
            self.finishLocked(reason: "lost")
        }
    }

    private func bumpPauseToken() -> UInt64 {
        pauseTokenLock.lock()
        defer { pauseTokenLock.unlock() }
        pauseToken &+= 1
        return pauseToken
    }

    private func isPauseTokenCurrent(_ token: UInt64) -> Bool {
        pauseTokenLock.lock()
        defer { pauseTokenLock.unlock() }
        return pauseToken == token
    }

    func pause(utterance: UInt64? = nil) -> Bool {
        queue.sync {
            guard speaking, let node = player else { return false }
            if let expected = utterance, expected != self.utterance { return false }
            if remotePaused { return utterance != nil }
            remotePaused = true
            node.pause()
            let tok = bumpPauseToken()
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                AudioFront.shared.pauseSpeakerEngineForRemote {
                    self?.isPauseTokenCurrent(tok) ?? false
                }
            }
            turn?.playbackStopped(atMs: CFAbsoluteTimeGetCurrent() * 1000)
            emit(kind: "level", value: 0, reason: nil)
            return true
        }
    }

    func resume(utterance: UInt64? = nil) -> Bool {
        queue.sync {
            guard speaking, let node = player else { return false }
            if let expected = utterance, expected != self.utterance { return false }
            if !remotePaused {
                guard utterance != nil else { return false }
                return (try? AudioFront.shared.speakerEngine())?.isRunning == true
            }
            guard (try? AudioFront.shared.speakerEngine())?.isRunning == true else { return false }
            _ = bumpPauseToken()
            remotePaused = false
            node.play()
            turn?.playbackStarted(atMs: CFAbsoluteTimeGetCurrent() * 1000)
            return true
        }
    }

    func pauseFromRemote() -> Bool {
        pause(utterance: nil)
    }

    func resumeFromRemote() -> Bool {
        resume(utterance: nil)
    }

    private func markPlayerTornDown(_ node: AVAudioPlayerNode) {
        teardownLock.lock()
        tornDownPlayers.insert(ObjectIdentifier(node))
        teardownLock.unlock()
    }

    private func isPlayerTornDown(_ node: AVAudioPlayerNode) -> Bool {
        teardownLock.lock()
        defer { teardownLock.unlock() }
        return tornDownPlayers.contains(ObjectIdentifier(node))
    }

    // MARK: - The call

    /// Installs the turn detector for a full-duplex call, or takes it away.
    ///
    /// With a detector in place `stepTurn` drives it and the verdicts act on the
    /// player before `verdict` hears them. Taking it away puts the volume back
    /// if the call ended ducked — the player outlives the call, and a reconnect
    /// would otherwise go on speaking at a quarter volume (docs/33).
    func setConversation(
        _ detector: VoiceTurn?,
        id: UUID,
        verdict: ((TurnVerdict) -> Void)?,
        spoken: ((UInt64, String) -> Void)?,
        envelope: ((UInt64, Int, Double, [Double]) -> Void)? = nil
    ) {
        queue.sync {
            if detector == nil && conversationID != id { return }
            conversationID = detector == nil ? nil : id
            turn = detector
            onVerdict = verdict
            onSpoken = spoken
            onEnvelope = envelope
            refusingSince = 0
            lastAudioMs = 0
            lastStepHadAudio = false
            lastVoiceAudioMs = nil
            audioCaptureAllowed = false
            clockTimer?.cancel()
            clockTimer = nil
            if detector == nil {
                ducked = false
                applyVolumeLocked()
            } else if speaking {
                // Installed over a turn already playing: the window that
                // `beginLocked` would have opened is opened now, late and
                // therefore long, which errs toward not ducking on the
                // player's own voice.
                turn?.playbackStarted(atMs: CFAbsoluteTimeGetCurrent() * 1000)
            }
            if detector != nil {
                startClockLocked()
            }
        }
    }

    /// The detector's second driver. The tap is the first, and the only one on
    /// a healthy stack; but a tap that stops delivering — the locked screen
    /// takes the input route with no interruption posted (docs/pitfall/162),
    /// and that is only the one way it has been seen — would otherwise leave a
    /// duck holding the volume down for ever, or a turn that never ends. The
    /// machine is written to be driven by time with no audio (VoiceTurn.swift,
    /// `stepTurnDetect`'s note): every quarter second, if no buffer has arrived
    /// for half a second, it is stepped with silence at the current time, and
    /// a stale duck resumes and a turn on the floor ends on schedule.
    ///
    /// Only when the tap is quiet. A silent step between two loud buffers is
    /// harmless to the timers, which measure time and not frames, but it would
    /// reset a `startFrames` count above one.
    private func startClockLocked() {
        lastStepMs = CFAbsoluteTimeGetCurrent() * 1000
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + .milliseconds(250), repeating: .milliseconds(250))
        timer.setEventHandler { [weak self] in
            guard let self = self, self.turn != nil else { return }
            let now = CFAbsoluteTimeGetCurrent() * 1000
            guard now - self.lastStepMs >= 500 else { return }
            self.stepLocked(
                db: -Double.infinity, atMs: now, audioMs: self.lastAudioMs, hasAudio: false)
        }
        timer.resume()
        clockTimer = timer
    }

    /// The user's turn that `stop` opened is over: the answer to it is about
    /// to be asked for, and new turns are admitted again. `token` is the
    /// `refusal` the stop's verdict carried; a stale one changes nothing.
    /// Asynchronous, because the run calls it from this queue as well as from
    /// its own tasks.
    func userTurnEnded(_ token: UInt64) {
        queue.async { [weak self] in
            guard let self = self, self.refusingSince == token else { return }
            self.refusingSince = 0
        }
    }

    /// One microphone buffer's level into the detector. Called from the tap on
    /// the audio thread; the step itself runs on `queue`, with the stamp the tap
    /// took, so the machine's clock is the delivery time and not the queue's.
    /// A buffer that arrives with no detector installed is dropped.
    ///
    /// On the neural path (NeuralFront.swift) this is one VAD frame rather
    /// than one buffer, with the frame's probability in `speech`.
    func stepTurn(id: UUID, db: Double, atMs: Double, audioMs: Double, speech: Double = .nan) {
        queue.async { [weak self] in
            guard let self = self, self.conversationID == id else { return }
            self.stepLocked(db: db, atMs: atMs, audioMs: audioMs, speech: speech)
        }
    }

    /// Smart Turn said the user is done, about the pause the machine announced
    /// at `pausedAtMs`. Ends the turn if that pause still stands; a verdict the
    /// user has already talked over changes nothing.
    func completeTurn(id: UUID, pausedAtMs: Double, atMs: Double) {
        queue.async { [weak self] in
            guard let self = self, self.conversationID == id,
                let event = self.turn?.complete(pausedAtMs: pausedAtMs, atMs: atMs)
            else { return }
            self.actLocked(event, atMs: atMs, audioMs: self.lastAudioMs, completed: true)
        }
    }

    private func stepLocked(
        db: Double, atMs: Double, audioMs: Double, speech: Double = .nan, hasAudio: Bool = true
    ) {
        lastStepMs = atMs
        lastAudioMs = audioMs
        lastStepHadAudio = hasAudio
        let priorVoice = turn?.state.lastVoiceMs
        let event = turn?.step(db: db, atMs: atMs, speech: speech)
        if hasAudio, turn?.state.lastVoiceMs != priorVoice {
            lastVoiceAudioMs = audioMs
        }
        guard let event = event else { return }
        actLocked(event, atMs: atMs, audioMs: audioMs, completed: false)
    }

    private func actLocked(_ event: VoiceTurnEvent, atMs: Double, audioMs: Double, completed: Bool) {
        var cut: SpeechPosition? = nil
        var token: UInt64 = 0
        switch event {
        case .duck:
            audioCaptureAllowed = !speaking && atMs - playbackEndedMs >= 500
            ducked = true
            applyVolumeLocked()
        case .resume:
            audioCaptureAllowed = false
            ducked = false
            applyVolumeLocked()
        case .stop:
            // The position is read inside stopLocked, before the node is
            // stopped, on this same queue turn: nothing can play between the
            // verdict and the cut.
            if speaking {
                cutUtterance = utterance
                cutting = true
                cut = stopLocked(reason: "interrupted")
                cutting = false
            }
            refusal &+= 1
            refusingSince = refusal
            token = refusal
            ducked = false
            applyVolumeLocked()
        case .end, .pause:
            break
        }
        onVerdict?(
            TurnVerdict(
                event: event, cut: cut, audioMs: audioMs, refusal: token, atMs: atMs,
                completed: completed, audioCaptureAllowed: audioCaptureAllowed && lastStepHadAudio,
                lastVoiceAudioMs: lastVoiceAudioMs))
        if let cut = cut {
            onSpoken?(cut.utterance, "interrupted")
        }
    }

    /// `set_speech_volume`. Writes the level the call is in right now and
    /// applies it; 0..1, clamped.
    func setVolume(_ value: Double) {
        queue.sync {
            let level = Float(max(0, min(1, value)))
            if ducked {
                duckVolume = level
            } else {
                fullVolume = level
            }
            applyVolumeLocked()
        }
    }

    /// The node's own volume, which is a mixer input gain and safe to set
    /// whether or not anything is playing.
    private func applyVolumeLocked() {
        player?.volume = ducked ? duckVolume : fullVolume
    }

    // MARK: - Bench

    #if DEBUG
        func beginCapture(label: String, path: String, seconds: Double) {
            queue.sync {
                self.label = label
                releaseCaptureLocked()
                let capacity = Int(seconds * SpeechOut.sampleRate)
                capture = UnsafeMutablePointer<Int16>.allocate(capacity: capacity)
                captureCapacity = capacity
                captureCount = 0
                capturePath = path
            }
        }

        /// A leg that is not taping. Both the buffer and the destination go:
        /// leaving the path standing is what made one tape hold two legs, the
        /// meter appending the second one to the first and `speech_report`
        /// writing both to the first one's file (docs/pitfall/197).
        func endCapture() {
            queue.sync {
                releaseCaptureLocked()
                capturePath = nil
            }
        }

        /// Writes what the tap collected and answers with how many frames it
        /// was. Called after the run has stopped, never during one.
        @discardableResult
        func flushCapture() -> Int {
            queue.sync {
                guard let capture = capture, let path = capturePath, captureCount > 0 else {
                    return 0
                }
                let data = Data(
                    bytes: UnsafeRawPointer(capture), count: captureCount * 2)
                do {
                    try data.write(to: URL(fileURLWithPath: path))
                } catch {
                    NSLog("RP-SPEECH capture write failed: %@", String(describing: error))
                }
                return captureCount
            }
        }

        private func releaseCaptureLocked() {
            capture?.deallocate()
            capture = nil
            captureCapacity = 0
            captureCount = 0
        }
    #endif

    func setLabel(_ value: String) {
        queue.sync {
            label = value
            lastError = nil
        }
    }

    /// A turn that could not start. Recorded and announced as a stop, so that a
    /// listener waiting for the voice to finish is told rather than left to time
    /// out, and so the reason reaches the record instead of only the log.
    func fail(_ message: String) {
        queue.async {
            self.lastError = message
            self.stops.append("failed")
            NSLog("RP-SPEECH could not speak: %@", message)
            if self.speaking {
                _ = self.stopLocked(reason: "failed")
            } else {
                // No `spoken`: `utterance` is the last turn that played, not
                // the one that failed, and a number nobody has is worse than
                // none. Only the bench reaches this branch.
                self.emit(kind: "speaking", value: 0, reason: "failed")
            }
        }
    }

    // MARK: - On the queue

    /// The playback node, kept between sentences so that a turn does not rebuild
    /// the stack twelve times.
    ///
    /// The kept pointer is asked whether it is still the current one, because
    /// the answer can be no and nothing here would otherwise know. `lost()` is
    /// the notice that the stack went away, and it cannot arrive in time: the
    /// teardown runs with AudioFront's lock held, so all it can do is dispatch
    /// the notice asynchronously. On a device run the gap was 1.3 seconds —
    /// long enough for the stack to be torn down, a fresh one to be built, and a
    /// sentence to be handed to the *previous* graph's node. AVAudioPlayerNode
    /// answers that with `player started when in a disconnected state`, which is
    /// an ObjC exception, which in Swift is an abort (docs/pitfall/201).
    ///
    /// What this closes is that window. A smaller one is left open on purpose:
    /// AudioFront's lock is released again before `play()`, so a teardown that
    /// lands in those few microseconds still reaches a stale node. It has never
    /// been observed, and the way to close it — holding the lock across `play()`
    /// — trades an abort nobody has seen for a deadlock everybody would: AVFAudio
    /// calls back into this object from inside `play()`.
    private func attachedPlayer() throws -> AVAudioPlayerNode {
        if let player = player, AudioFront.shared.reclaimSpeaker(player) { return player }
        // Whatever it was pointing at belongs to a graph that no longer exists.
        player = nil
        let speaker = try AudioFront.shared.acquireSpeaker(
            onWillTeardown: { [weak self] node in
                self?.markPlayerTornDown(node)
            },
            onLost: { [weak self] node, cutActive in
                self?.lost(forNode: node, cutActiveUtterance: cutActive)
            })
        let node = speaker.player
        // format: nil, always. This bus is already connected to the main mixer
        // and installing a tap with an explicit format on a connected bus is
        // refused. 100 ms of frames is the smallest the header allows.
        node.installTap(onBus: 0, bufferSize: SpeechOut.tapFrames, format: nil) {
            [weak self] buffer, _ in
            self?.meter(buffer)
        }
        player = node
        applyVolumeLocked()
        return node
    }

    private func beginLocked(utterance: UInt64) {
        speaking = true
        remotePaused = false
        _ = bumpPauseToken()
        audioCaptureAllowed = false
        self.utterance = utterance
        generation &+= 1
        sawLast = false
        openIndex = nil
        dryAtMs = nil
        pending = 0
        startedAt = CFAbsoluteTimeGetCurrent()
        // A turn that reached the player did not fail on its way to speaking,
        // whatever the one before it did. Not every run sets a label first: the
        // live bench synthesises in Rust and only ever arrives here.
        lastError = nil
        clock.reset(sampleRate: SpeechOut.sampleRate, baseMs: 0)
        sentenceStartFrame.removeAll(keepingCapacity: true)
        sentenceFrames.removeAll(keepingCapacity: true)
        rows.removeAll(keepingCapacity: true)
        levelDb.removeAll(keepingCapacity: true)
        levelAt.removeAll(keepingCapacity: true)
        lastLevelAt = 0
        firstTapFrames = 0
        tapBuffers = 0
        turn?.playbackStarted(atMs: CFAbsoluteTimeGetCurrent() * 1000)
        // A turn that starts inside a duck starts quiet, and comes up when the
        // duck resolves; a node kept from the last turn carries whatever it
        // was last set to.
        applyVolumeLocked()
        emit(kind: "speaking", value: 1, reason: nil)
    }

    private func stopLocked(reason: String) -> SpeechPosition {
        guard speaking, let node = player else {
            return SpeechPosition(
                speaking: false, utterance: utterance, index: -1, charOffset: 0, playedMs: 0)
        }
        let at = positionLocked()
        // Before stop(), so that the handlers stop() runs for the buffers it
        // discards are already stale when they arrive.
        generation &+= 1
        remotePaused = false
        _ = bumpPauseToken()
        if reason != "done", utterance > 0 {
            cutUtterance = max(cutUtterance ?? 0, utterance)
        }
        node.stop()
        pending = 0
        openIndex = nil
        dryAtMs = nil
        stops.append(reason)
        finishLocked(reason: reason)
        return at
    }

    /// Everything both endings share. The player node stays attached and the tap
    /// stays installed: the next turn is one `play()` away and rebuilding the
    /// connection would cost what AudioFront's pause is there to avoid.
    private func finishLocked(reason: String) {
        speaking = false
        remotePaused = false
        AudioFront.shared.releaseSpeaker()
        playbackEndedMs = CFAbsoluteTimeGetCurrent() * 1000
        turn?.playbackStopped(atMs: playbackEndedMs)
        emit(kind: "level", value: 0, reason: nil)
        emit(kind: "speaking", value: 0, reason: reason)
        onPlayhead?(PlayheadEvent.ended(utterance: utterance, reason: reason))
        if !cutting {
            onSpoken?(utterance, reason)
        }
    }

    private func positionLocked() -> SpeechPosition {
        let frame = playedFrameLocked()
        let where_ = clock.locate(frame: frame)
        return SpeechPosition(
            speaking: speaking, utterance: utterance, index: where_?.index ?? -1,
            charOffset: where_?.charOffset ?? 0, playedMs: clock.msFor(frame: frame))
    }

    /// Frames of speech the listener has actually heard.
    ///
    /// `playerTime` counts what the node has handed downstream, which is ahead
    /// of the ear by however long the rest of the chain and the hardware hold
    /// on to it. `outputPresentationLatency` is read every time rather than
    /// cached: the header says it changes when the engine starts and stops and
    /// when connections change, and this engine does both between turns.
    /// The node's own position at its last render, before any output latency:
    /// how far it has consumed the queue, which is what says whether a piece
    /// arriving now can still be spliced on the end.
    private func renderedFrameLocked() -> Int? {
        guard let node = player, let render = node.lastRenderTime,
            let time = node.playerTime(forNodeTime: render)
        else { return nil }
        return Int(time.sampleTime)
    }

    /// Milliseconds on CLOCK_UPTIME_RAW, the clock Rust stamps its marks with
    /// (src/tts/player.rs `mono_ms`) and the silent bench logs on.
    static func monoMs() -> Double {
        HarnessClock.nowMs()
    }

    private func playedFrameLocked() -> Int {
        guard let node = player, let render = node.lastRenderTime,
            let time = node.playerTime(forNodeTime: render)
        else { return 0 }
        let latency = Int((node.outputPresentationLatency * SpeechOut.sampleRate).rounded(.up))
        return max(0, Int(time.sampleTime) - latency)
    }

    private func completed(
        generation: UInt64, index: Int, chars: Int, bytes: Int, frames: Int, startFrame: Int,
        enqueuedAtMs: Double, complete: Bool
    ) {
        guard generation == self.generation, speaking, let node = self.player,
            !isPlayerTornDown(node)
        else { return }
        pending -= 1
        if complete {
            onPlayhead?(PlayheadEvent.played(utterance: utterance, index: index))
        }

        let completionFrame = playedFrameLocked()
        let endFrame = startFrame + frames
        rows.append(
            SpeechSentenceRow(
                index: index, chars: chars, bytes: bytes, frames: frames,
                startFrame: startFrame, completionFrame: completionFrame,
                latencyMs: Double(completionFrame - endFrame) / SpeechOut.sampleRate * 1000,
                enqueuedAtMs: enqueuedAtMs,
                completedAtMs: (CFAbsoluteTimeGetCurrent() - startedAt) * 1000))

        guard pending == 0 else { return }
        // The queue looks empty. Confirm it on a second pass through this same
        // queue rather than here: a sentence may be being scheduled right now,
        // in which case this is a gap between sentences and not the end of a
        // turn.
        let drainGeneration = self.generation
        queue.async { [weak self] in
            guard let self = self, self.speaking, self.pending == 0,
                drainGeneration == self.generation
            else { return }
            // Dry inside a sentence still arriving: wait for the next piece
            // with the node running (rule 1's exception).
            if let open = self.openIndex, !self.sawLast {
                if self.dryAtMs == nil {
                    self.underruns += 1
                    self.dryAtMs = SpeechOut.monoMs()
                    NSLog(
                        "RP-TTS dry utt=%llu idx=%d at=%.1f", self.utterance, open,
                        self.dryAtMs ?? 0)
                    VoiceHarness.shared.log(
                        "tts-dry", at: self.dryAtMs ?? HarnessClock.nowMs(),
                        ["utterance": self.utterance, "index": open])
                }
                return
            }
            if !self.sawLast {
                self.underruns += 1
                NSLog("RP-SPEECH ran dry before the last sentence")
            }
            _ = self.stopLocked(reason: self.sawLast ? "done" : "underrun")
        }
    }

    /// The whole routing picture in one line, because "no sound came out of the
    /// headphones" is not answerable from a port type alone: what was asked for
    /// (category, mode, options), what the system settled on (both halves of the
    /// route, with names and rates — HFP runs at 8 or 16 kHz and A2DP at 44.1 or
    /// 48, so the rate says which profile is up) and what else was on offer.
    #if os(iOS)
        private func describeRoute(_ session: AVAudioSession) -> String {
            let route = session.currentRoute
            let ports = { (list: [AVAudioSessionPortDescription]) in
                list.map { "\($0.portType.rawValue)/\($0.portName)" }.joined(separator: "+")
            }
            let available = (session.availableInputs ?? []).map {
                "\($0.portType.rawValue)/\($0.portName)"
            }.joined(separator: "+")
            return "cat=\(session.category.rawValue) mode=\(session.mode.rawValue) "
                + "opts=\(session.categoryOptions.rawValue) "
                + "out=\(ports(route.outputs)) in=\(ports(route.inputs)) "
                + "rate=\(session.sampleRate) available=\(available)"
        }
    #endif

    private func reportLocked() -> SpeechReport {
        var captured = 0
        var path: String? = nil
        #if DEBUG
            captured = captureCount
            path = capturePath
        #endif
        #if os(iOS)
            let session = AVAudioSession.sharedInstance()
            let sessionOutputLatencyMs = session.outputLatency * 1000
            let ioBufferDurationMs = session.ioBufferDuration * 1000
            let outputVolume = Double(session.outputVolume)
            let sessionSampleRate = session.sampleRate
            let outputRoute = describeRoute(session)
        #else
            let sessionOutputLatencyMs = 0.0
            let ioBufferDurationMs = 20.0
            let outputVolume = 1.0
            let sessionSampleRate = player?.engine?.outputNode.outputFormat(forBus: 0).sampleRate ?? 0
            let outputRoute = "macos-default"
        #endif
        return SpeechReport(
            label: label, sentences: rows, levelDb: levelDb, levelIntervalMs: levelAt,
            firstTapFrames: firstTapFrames, tapBuffers: tapBuffers, underruns: underruns,
            stops: stops,
            outputPresentationLatencyMs: (player?.outputPresentationLatency ?? 0) * 1000,
            sessionOutputLatencyMs: sessionOutputLatencyMs,
            ioBufferDurationMs: ioBufferDurationMs,
            outputVolume: outputVolume, sessionSampleRate: sessionSampleRate,
            outputRoute: outputRoute,
            playbackFormat: describeFormat(playbackFormat), capturedFrames: captured,
            capturePath: path, error: lastError)
    }

    // MARK: - The audio thread

    /// The player's own output bus, which is the orb's input and the bench's
    /// tape. Runs on the audio thread: no locks, no allocation.
    private func meter(_ buffer: AVAudioPCMBuffer) {
        let frames = Int(buffer.frameLength)
        guard frames > 0, let channel = buffer.floatChannelData?[0] else { return }

        var sum: Float = 0
        for i in 0..<frames {
            let v = channel[i]
            sum += v * v
        }
        let rms = (sum / Float(frames)).squareRoot()
        let db = SpeechOut.levelDb(rms: Double(rms))
        let mapped = SpeechOut.mapLevel(db: db)
        let now = CFAbsoluteTimeGetCurrent()

        #if DEBUG
            if let capture = capture, captureCount + frames <= captureCapacity {
                for i in 0..<frames {
                    let clamped = max(-1.0, min(1.0, channel[i]))
                    capture[captureCount + i] = Int16(
                        (clamped * 32768.0).rounded().clamped(to: -32768...32767))
                }
                captureCount += frames
            }
        #endif

        queue.async { [weak self] in
            guard let self = self, self.speaking else { return }
            if self.tapBuffers == 0 {
                self.firstTapFrames = frames
                NSLog("RP-SPEECH first tap buffer %d frames", frames)
            }
            self.tapBuffers += 1
            self.levelDb.append(db)
            self.levelAt.append(self.lastLevelAt == 0 ? 0 : (now - self.lastLevelAt) * 1000)
            self.lastLevelAt = now
            self.emit(kind: "level", value: mapped, reason: nil)
        }
    }

    private func emit(kind: String, value: Double, reason: String?) {
        emitter?(kind, value, reason)
    }
}

extension Float {
    fileprivate func clamped(to range: ClosedRange<Float>) -> Float {
        Swift.min(Swift.max(self, range.lowerBound), range.upperBound)
    }
}
