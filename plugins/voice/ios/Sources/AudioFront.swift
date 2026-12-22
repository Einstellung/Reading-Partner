// The microphone itself, held apart from the hold that listens to it.
//
// Its lifetime is one voice mode, not one press. The first hold of a voice mode
// builds the session, the voice-processing IO unit, the engine and the tap; the
// holds after it inherit all four. Measured on an iPhone 16 running iOS 26.6,
// 28 holds: press to first audio buffer is 1082 ms (490-1277) when the stack is
// rebuilt every time and 304 ms (120-316) when it is inherited, and the head of
// a short sentence survives 9 times out of 9 on the second number against 2 out
// of 13 on the first. The rebuild is `setVoiceProcessingEnabled(true)` plus the
// `engine.start()` on the unit it rebuilds; reading the hardware format is not
// part of it (0-12 ms in every hold).
//
// What is kept between holds is kept with `pause()`, never `stop()`: Apple
// documents `stop()` as releasing the resources `prepare()` allocated, which is
// the rebuild the next press would then pay for again. The tap stays installed
// with nothing behind it and its buffers are dropped at a nil sink.
//
// The cost is the orange indicator. It lights at `engine.start()` and not at
// `setActive(true)` (docs/pitfall/167), so it is lit for as long as the engine
// is kept — from the user's first word to the moment they leave voice mode.
// That is why nothing here warms the engine up on the way into voice mode, and
// why `close()` exists and is called the instant voice mode ends: the indicator
// has to go out with it.
//
// Nothing releases the engine for idleness. A user who stops to think, to read
// an answer, or to scroll comes back to an inherited microphone; an idle timer
// would make exactly that pause the most expensive thing they can do.
//
// iOS takes the microphone back on its own, and the window in which it can do so
// is now the whole voice mode rather than one press. Three notifications below
// answer for that: an interruption beginning, an input route that went empty,
// and the app leaving the screen — which is the one a locked screen gives,
// because a locked screen backgrounds the app without ever posting an
// interruption (docs/pitfall/162). Parked, any of them tears the stack down and
// the next press rebuilds. Mid-hold, they only refuse the keep: the run owns its
// own teardown, and what would be kept is exactly what just broke.
//
// One rule this file enforces rather than describes: the indicator probe below
// and a hold cannot share a run. Every probe call, `off` included, tears the
// whole stack down on its way in, so the first hold after one is refused — the
// stack goes back to nothing, the refusal says so, and the hold after that is a
// clean cold start. It used to serve that hold instead, paying for the probe's
// teardown inside it, and a round of twenty-one holds went in the bin: the bill
// landed on the `session` step and nothing in the record said so
// (docs/pitfall/168).
//
// Locks: `lock` guards the state machine below and is the one held across calls
// into AVAudioEngine. `sinkLock` guards a single closure reference and is the
// only lock the tap callback takes. They are always taken in that order and
// never the other way round, which is what keeps `engine.pause()` — a call that
// waits for the audio thread to come to rest — from waiting on a tap callback
// that is itself waiting for the lock the pauser holds. The notification
// handlers take `lock` on a queue of their own, never on the thread the
// notification arrived on and never on the main one, so a teardown that takes
// half a second cannot land in the middle of a frame.

import AVFoundation
import Foundation
#if os(iOS)
    import UIKit
#elseif os(macOS)
    import AppKit
#endif

/// How far up the audio stack the indicator probe stops, and stays.
///
/// The orange microphone indicator has no normative documentation of any kind —
/// Apple describes what it means, never what turns it on — so the only way to
/// learn which of these four steps lights it is to stop at each one and look at
/// the status bar. Nothing here transcribes, and `recording` keeps no audio: it
/// reads each buffer's samples and drops them, so that the difference between it
/// and `tap` is whether the audio is really being consumed rather than merely
/// delivered.
///
/// Whatever it measures is an observation and not a contract. A later iOS may
/// light the indicator one step earlier without telling anybody.
enum IndicatorStage: String {
    case off
    case session
    case engine
    case tap
    case recording
}

/// The probe's answer, which is the whole of what the bench can show about it:
/// where it stopped, and enough of the stack's state to prove it stopped there.
/// Encoded straight to the invoke, so the property names are the wire names and
/// the Rust struct beside it has to spell the same ones.
struct IndicatorProbeState: Encodable {
    let stage: String
    let sessionActive: Bool
    let engineRunning: Bool
    let tapInstalled: Bool
    /// How many buffers the tap has delivered since this stage was entered. Zero
    /// on the two stages that install no tap, and the only thing that separates
    /// "a tap is installed" from "a tap is being called".
    let buffers: Int
    /// Linear RMS of the last buffer read, on the recording stage only. A number
    /// about loudness, never about what was said.
    let level: Double
    let inputs: String
}

/// One `RP-DICT <step> +<n>ms` line. Shared with DictationRun so that the steps
/// on either side of the hand-off are the same shape and measured from the same
/// zero — the moment the finger went down.
///
/// The line is a debug build's only. The numbers themselves are not: they go to
/// the webview on every build through DictationTiming, which is what the bench
/// reads and writes to the device. A shipping build has nothing to say to the
/// system log about how long a press took.
///
/// Returns what it printed, so that TimingLog can keep the same number without
/// reading the clock a second time and disagreeing with the log by a hair. The
/// result is not discardable: a step worth a line is a step worth keeping, and
/// the compiler asking about it is how the two roads stay in step.
func markStep(_ step: String, since start: CFAbsoluteTime) -> Double {
    let ms = (CFAbsoluteTimeGetCurrent() - start) * 1000
    #if DEBUG
        NSLog("RP-DICT %@ +%.0fms", step, ms)
    #endif
    return ms
}

/// A format as one comparable line. Sample rate, channels, layout and sample
/// type are all things that have silently differed from what was expected here
/// (docs/pitfall/132, /133), so all four are printed.
func describeFormat(_ format: AVAudioFormat) -> String {
    "\(Int(format.sampleRate))Hz \(format.channelCount)ch "
        + "\(format.isInterleaved ? "interleaved" : "deinterleaved") "
        + "fmt=\(format.commonFormat.rawValue)"
}

final class AudioFront {
    /// One microphone, one process. A second engine on the same session is the
    /// failure that leaves a microphone open with nobody listening, and the
    /// whole point of keeping one is that something outlives the press.
    static let shared = AudioFront()

    /// What `open` hands back: the engine, which the caller watches for
    /// reconfiguration and re-reads the input format from once the recogniser is
    /// up, and the format the tap was installed with. Whether this press paid
    /// for the build or inherited it is in the timing, not here — nothing in a
    /// run behaves differently for it.
    struct Opened {
        let engine: AVAudioEngine
        let format: AVAudioFormat
        /// The playback node, when this stack has one. A hold never asks for one
        /// and never looks at it; it is here because the same stack serves both
        /// halves of a conversation.
        let player: AVAudioPlayerNode?
    }

    /// What `acquireSpeaker` hands back. The engine comes with it because the
    /// player must not be touched while the engine is not running, and that is a
    /// question only the engine can answer.
    struct Speaker {
        let engine: AVAudioEngine
        let player: AVAudioPlayerNode
    }

    private let lock = NSLock()
    private var engine: AVAudioEngine?
    private var format: AVAudioFormat?
    private var tapInstalled = false
    private var sessionActive = false
    private var stage: IndicatorStage = .off

    /// The playback node, attached to the engine above and connected to the main
    /// mixer. Built with the stack, torn down with it, and never rebuilt on its
    /// own: a player that outlived its engine is a use-after-free waiting for
    /// the next `play()`.
    private var player: AVAudioPlayerNode?
    /// True between `acquireSpeaker` and `releaseSpeaker`. The only thing it
    /// changes is whether the end of a hold may park the engine: pausing an
    /// engine somebody is speaking through would stop the speech mid-word.
    private var speakerHeld = false
    /// Told when the stack goes away under it. Called asynchronously, always —
    /// the teardown runs with `lock` held and the speaker's answer to being lost
    /// is a call back into this object.
    private var onSpeakerLost: ((AVAudioPlayerNode, Bool) -> Void)?
    private var onWillTeardownSpeaker: ((AVAudioPlayerNode) -> Void)?
    private var onAudioLifecycle: ((PlayheadEvent) -> Void)?

    /// True when this stack was built for the silent bench (VoiceHarness.swift):
    /// no input node, a fed sink, a muted main mixer. A stack built one way is
    /// never handed to a caller who wants the other.
    private var harnessBuilt = false
    private var harnessMixer: AVAudioMixerNode?
    /// True when this stack was built for standalone speech output without a
    /// microphone (`.playback` + `.spokenAudio` on iOS, no `inputNode` touch).
    private var playbackOnlyBuilt = false
    /// True when the active call explicitly opts in to staying open on screen lock.
    private var keepMicrophoneInBackground = false

    /// Set by the bench only, to run one leg of the echo experiment with the
    /// voice-processing unit off (docs/33). Nothing in the app writes it; a hold
    /// with it unset behaves exactly as it always has.
    static var voiceProcessingOverride: Bool?

    /// True between `open` and `release`: a run has the microphone right now and
    /// owns its teardown. What the notification handlers may do depends on it.
    private var holding = false
    /// Set when one of them fired while a run had the microphone. The release
    /// then tears down whatever the run asked for, because what it wanted kept is
    /// the thing that broke.
    private var lostDuringHold = false

    /// Whether anything has asked for a probe in this process. `off` and "never
    /// probed" leave the same state behind and are not the same fact about a
    /// press: one of them means somebody parked the microphone and put it back.
    private var probeEverSet = false
    /// Whether a probe has been in the audio stack since the last hold — which
    /// is the question a press has to ask, and it is not "is one parked now".
    /// Every `setIndicatorProbe` call tears the stack down on its way in,
    /// including the one that asks for `off`, so the button that puts the probe
    /// away is itself the thing that destroys a kept engine. A press that
    /// checked the parked stage would let that one through and report a cold
    /// build as the third hold of a run (docs/pitfall/168).
    private var probeTouchedSinceHold = false

    typealias Sink = (AVAudioPCMBuffer, AVAudioTime?) -> Void
    /// Guarded by its own lock and never called while that lock is held.
    private let sinkLock = NSLock()
    private var sink: Sink?

    /// The probe's own tally, so a stage that is supposed to be consuming audio
    /// can be seen to be consuming it. Counts and a level, never content.
    private var probeBuffers = 0
    private var probeLevel: Float = 0

    /// Where the notifications are answered. Never the main queue: the answer to
    /// one of them is a teardown, and a teardown's `setActive(false)` is worth
    /// hundreds of milliseconds.
    private let lifecycleQueue = DispatchQueue(label: "com.readingpartner.voice.lifecycle")
    /// Kept because the call hands them back and they are never given up: this
    /// object is the process's, and so is what it subscribes to.
    private var lifecycleObservers: [NSObjectProtocol] = []

    private init() {
        observeLifecycle()
    }

    // MARK: - A hold

    /// Opens the microphone and points it at `sink`.
    ///
    /// Synchronous on purpose, like every other lock-taking helper in this
    /// plugin: taking a lock directly inside an `async` function blocks a
    /// cooperative thread, which the compiler warns about and Swift 6 rejects.
    ///
    /// `pressedAt` is the caller's zero, not this call's, so the lines this
    /// emits are directly comparable with the ones the run emits after it.
    /// `timing` is the run's, for the same reason: the steps this half of the
    /// press produces and the steps the other half produces end up in one
    /// record, which is what the bench writes to the device (DictationTiming).
    func open(
        pressedAt: CFAbsoluteTime,
        timing: TimingLog,
        needsPlayer: Bool = false,
        allowBackground: Bool = false,
        sink: @escaping Sink
    ) throws -> Opened {
        lock.lock()
        defer { lock.unlock() }

        // Where the probe was standing when the finger went down and whether it
        // has been in here at all since the last hold, both recorded whatever
        // happens next. A press whose numbers cannot be checked against them
        // afterwards is a press nobody can trust.
        timing.recordProbeStage(probeStageNameLocked(), touched: probeTouchedSinceHold)

        // A probe and a hold cannot share a run. Not merely the microphone: any
        // probe call tears the whole stack down on its way in, so a run of holds
        // that a probe happened in the middle of is two runs with a gap, and the
        // hold after the gap is a cold build wearing the number of a warm one.
        // Serving it anyway is what put a round of twenty-one holds in the bin
        // (docs/pitfall/168).
        //
        // The refusal costs exactly one press: the stack goes back to nothing
        // here, and the flag clears, so the press after this one is a clean cold
        // start and every press after that is an ordinary one. Doing that
        // teardown inside a press that is *served* is the trap — the bill lands
        // on its `session` step and the row looks normal.
        if probeTouchedSinceHold {
            NSLog(
                "RP-DICT front refused a hold: the probe has had the stack since the last one "
                    + "(now %@)", stage.rawValue)
            teardownLocked()
            probeTouchedSinceHold = false
            throw DictationError(
                "The indicator probe has had the microphone since the last hold, so this one "
                    + "was refused and the audio stack put back to nothing. The holds before it "
                    + "are not a run any more — start over from the next hold.")
        }

        lostDuringHold = false
        if engine != nil, harnessBuilt != VoiceHarness.shared.isArmed {
            teardownLocked()
        }
        if let reused = reuseLocked(
            pressedAt: pressedAt, timing: timing, needsPlayer: needsPlayer, sink: sink)
        {
            holding = true
            keepMicrophoneInBackground = allowBackground
            return reused
        }
        let opened = try openFreshLocked(
            pressedAt: pressedAt, timing: timing, needsPlayer: needsPlayer, sink: sink)
        holding = true
        keepMicrophoneInBackground = allowBackground
        return opened
    }

    /// The fast path: an engine from a previous press, still built, still voice-
    /// processed, still tapped. Returns nil when there is nothing to reuse or
    /// when what there is cannot be trusted, and the caller then pays for a
    /// fresh one — every reason is recorded, because a voice mode that quietly
    /// rebuilt every time would read as "reuse does not help".
    private func reuseLocked(
        pressedAt: CFAbsoluteTime,
        timing: TimingLog,
        needsPlayer: Bool,
        sink: Sink?
    ) -> Opened? {
        guard let engine = engine, let format = format, tapInstalled, sessionActive else {
            timing.recordReuseSkipped("nothing was standing to reuse")
            return nil
        }

        // A player is an addition, never a subtraction: a hold that wants no
        // player is served perfectly well by a stack that has one, so this is
        // checked in one direction only. That is what keeps "the user spoke
        // first, then held to talk" from paying for a rebuild.
        if needsPlayer && player == nil {
            timing.recordReuseSkipped("the kept stack has no player node")
            teardownLocked()
            return nil
        }
        // The bench turns voice processing off for one leg of the echo
        // experiment. A stack built the other way answers a different question,
        // so it is not inherited.
        if let wanted = AudioFront.voiceProcessingOverride,
            engine.inputNode.isVoiceProcessingEnabled != wanted
        {
            timing.recordReuseSkipped("the kept stack has the wrong voice-processing state")
            teardownLocked()
            return nil
        }

        // The graph can move while nobody is holding it — a headset, a call, a
        // route change. A tap whose format disagrees with the node it sits on is
        // never called at all rather than failing, so this is checked instead of
        // assumed (docs/pitfall/132).
        let current = engine.inputNode.outputFormat(forBus: 0)
        guard current.isEqual(format) else {
            NSLog(
                "RP-DICT front cannot reuse: the microphone went from %@ to %@",
                describeFormat(format), describeFormat(current))
            timing.recordReuseSkipped("the microphone changed format between holds")
            teardownLocked()
            return nil
        }

        setSink(sink)
        // Marked before the restart rather than after it: on this path the
        // session never went inactive and the IO unit was never rebuilt, so
        // these four are what the press inherited and not what it paid for.
        // What restarting a paused engine costs then stands on its own, as
        // `capturing` minus `microphoneFormat`.
        timing.mark("session", since: pressedAt)
        timing.mark("inputNode", since: pressedAt)
        timing.mark("voiceProcessing", since: pressedAt)
        timing.mark("microphoneFormat", since: pressedAt)
        if !engine.isRunning {
            do {
                try engine.start()
            } catch {
                NSLog("RP-DICT front reuse start failed: %@", DictationError.describe(error))
                timing.recordReuseSkipped("the kept engine would not start")
                teardownLocked()
                return nil
            }
        }
        guard engine.isRunning else {
            NSLog("RP-DICT front reuse start returned without running")
            timing.recordReuseSkipped("the kept engine started without running")
            teardownLocked()
            return nil
        }

        timing.recordReuse(true)
        NSLog("RP-DICT front reused")
        return Opened(engine: engine, format: format, player: player)
    }

    /// The slow path, which the first hold of a voice mode takes. This is the
    /// sequence the timings above were measured on, and the order is load-
    /// bearing: voice processing before any format is read, the format read
    /// before the tap, the tap before `prepare()`, and `mainMixerNode` touched
    /// by nobody (docs/pitfall/133).
    private func openFreshLocked(
        pressedAt: CFAbsoluteTime,
        timing: TimingLog,
        needsPlayer: Bool,
        sink: Sink?
    ) throws -> Opened {
        teardownLocked()

        if VoiceHarness.shared.isArmed {
            return try openHarnessLocked(pressedAt: pressedAt, timing: timing, sink: sink)
        }

        try configureSessionLocked()
        timing.mark("session", since: pressedAt)

        let engine = AVAudioEngine()
        self.engine = engine
        // The first read of `inputNode` is where the input audio unit is
        // instantiated and the hardware asked about itself. It gets its own mark
        // so that `voiceProcessing` means one line and this means the other.
        let input = engine.inputNode
        timing.mark("inputNode", since: pressedAt)

        do {
            try input.setVoiceProcessingEnabled(AudioFront.voiceProcessingOverride ?? true)
        } catch {
            throw DictationError(
                "The microphone could not be prepared: \(DictationError.describe(error))")
        }
        timing.mark("voiceProcessing", since: pressedAt)

        // Read after the session is active and voice processing is on: both
        // change what the input node reports. This one read is the format the tap
        // is installed with, the format the pre-roll holds, and later the
        // converter's input side. It is not where the time goes: 0-12 ms in
        // every hold ever measured. The line above it and `startLocked` below it
        // are what a cold press pays for.
        let hardwareFormat = input.outputFormat(forBus: 0)
        NSLog("RP-DICT microphone=%@", describeFormat(hardwareFormat))
        timing.mark("microphoneFormat", since: pressedAt)
        guard hardwareFormat.sampleRate > 0 else {
            throw DictationError(
                "The microphone did not open. The audio session never became active.")
        }

        setSink(sink)
        input.installTap(onBus: 0, bufferSize: 4096, format: hardwareFormat) {
            [weak self] buffer, when in
            self?.deliver(buffer, at: when)
        }
        tapInstalled = true

        engine.prepare()

        // After prepare() and before start(), and connected with an explicit
        // 24 kHz mono float32 format on this edge only. Nothing here gives a
        // format to anything touching `outputNode`: what the main mixer hands
        // the hardware is the engine's business, and taking it over is what
        // docs/pitfall/133 is about.
        if needsPlayer {
            let node = AVAudioPlayerNode()
            engine.attach(node)
            // Each step separately, and the graph read back after each: the leg
            // that aborts is the one that tore a stack down first, and the
            // difference between it and the three that work has to be in this
            // order or in what one of these calls quietly does not do.
            #if DEBUG
                NSLog(
                    "RP-SPEECH build attach ok attached=%d",
                    engine.attachedNodes.contains(node) ? 1 : 0)
            #endif
            engine.connect(node, to: engine.mainMixerNode, format: SpeechOut.playbackFormat)
            #if DEBUG
                NSLog(
                    "RP-SPEECH build connect ok nodeOut=%d mixerOut=%d vpio=%d running=%d "
                        + "mixerFmt=%@ outIn=%@ outHw=%@",
                    engine.outputConnectionPoints(for: node, outputBus: 0).count,
                    engine.outputConnectionPoints(for: engine.mainMixerNode, outputBus: 0).count,
                    engine.inputNode.isVoiceProcessingEnabled ? 1 : 0,
                    engine.isRunning ? 1 : 0,
                    describeFormat(engine.mainMixerNode.outputFormat(forBus: 0)),
                    describeFormat(engine.outputNode.inputFormat(forBus: 0)),
                    describeFormat(engine.outputNode.outputFormat(forBus: 0)))
            #endif
            player = node
        }

        try startLocked(engine)
        #if DEBUG
            if let node = player {
                NSLog(
                    "RP-SPEECH build start ok nodeOut=%d mixerOut=%d vpio=%d running=%d "
                        + "mixerFmt=%@ outIn=%@ outHw=%@",
                    engine.outputConnectionPoints(for: node, outputBus: 0).count,
                    engine.outputConnectionPoints(for: engine.mainMixerNode, outputBus: 0).count,
                    engine.inputNode.isVoiceProcessingEnabled ? 1 : 0,
                    engine.isRunning ? 1 : 0,
                    describeFormat(engine.mainMixerNode.outputFormat(forBus: 0)),
                    describeFormat(engine.outputNode.inputFormat(forBus: 0)),
                    describeFormat(engine.outputNode.outputFormat(forBus: 0)))
            }
        #endif

        self.format = hardwareFormat
        timing.recordReuse(false)
        NSLog("RP-DICT front built player=%@", needsPlayer ? "yes" : "no")
        return Opened(engine: engine, format: hardwareFormat, player: player)
    }

    /// The bench's stack (VoiceHarness.swift). The microphone is never asked
    /// for: `.playback` rather than `.playAndRecord`, the input node never read
    /// (the first read is what instantiates the input unit), and the sink fed by
    /// the harness at the tap's own size and rate. The player goes through a
    /// mixer of its own so that its output can be tapped at full level while the
    /// main mixer, muted, sends silence to the hardware.
    private func openHarnessLocked(
        pressedAt: CFAbsoluteTime,
        timing: TimingLog,
        sink: Sink?
    ) throws -> Opened {
        #if os(iOS)
            let session = AVAudioSession.sharedInstance()
            do {
                try session.setCategory(.playback, mode: .default, options: [])
                try session.setActive(true)
            } catch {
                throw DictationError(
                    "The bench's playback session would not start: \(DictationError.describe(error))")
            }
        #endif
        sessionActive = true
        timing.mark("session", since: pressedAt)

        let engine = AVAudioEngine()
        self.engine = engine
        let node = AVAudioPlayerNode()
        let tapMixer = AVAudioMixerNode()
        engine.attach(node)
        engine.attach(tapMixer)
        engine.connect(node, to: tapMixer, format: SpeechOut.playbackFormat)
        engine.connect(tapMixer, to: engine.mainMixerNode, format: SpeechOut.playbackFormat)
        engine.mainMixerNode.outputVolume = 0
        tapMixer.installTap(onBus: 0, bufferSize: 2400, format: nil) { buffer, when in
            VoiceHarness.shared.capture(buffer, when: when)
        }
        engine.prepare()
        player = node
        harnessMixer = tapMixer
        harnessBuilt = true
        try startLocked(engine)

        let format = VoiceHarness.inputFormat
        self.format = format
        setSink(sink)
        VoiceHarness.shared.startFeeding { [weak self] buffer in
            self?.deliver(buffer)
        }
        timing.recordReuse(false)
        #if os(iOS)
            let harnessLatencyMs = (session.outputLatency + session.ioBufferDuration) * 1000
        #else
            let harnessLatencyMs = 0.0
        #endif
        VoiceHarness.shared.stackBuilt(outputLatencyMs: harnessLatencyMs)
        NSLog(
            "RP-DICT front built for the harness: no microphone, main mixer at %.2f",
            engine.mainMixerNode.outputVolume)
        return Opened(engine: engine, format: format, player: node)
    }

    /// Standalone playback stack: `.playback` + `.spokenAudio` on iOS, no
    /// `inputNode` access, no microphone indicator or Bluetooth HFP downgrade.
    private func openPlaybackOnlyLocked() throws -> Speaker {
        teardownLocked()

        #if os(iOS)
            let session = AVAudioSession.sharedInstance()
            do {
                try session.setCategory(.playback, mode: .spokenAudio, options: [])
                try session.setActive(true)
            } catch {
                throw DictationError(
                    "The playback audio session would not start: \(DictationError.describe(error))")
            }
        #endif
        sessionActive = true

        let engine = AVAudioEngine()
        self.engine = engine
        let node = AVAudioPlayerNode()
        engine.attach(node)
        engine.connect(node, to: engine.mainMixerNode, format: SpeechOut.playbackFormat)
        engine.prepare()
        player = node
        playbackOnlyBuilt = true

        do {
            try startLocked(engine)
        } catch {
            teardownLocked()
            throw error
        }

        NSLog("RP-SPEECH front built playback-only")
        return Speaker(engine: engine, player: node)
    }

    /// Whether the stack standing now is the bench's. ConversationRun asks, to
    /// keep its own no-input-route check off a stack that never has one.
    var isHarnessStack: Bool {
        lock.lock()
        defer { lock.unlock() }
        return harnessBuilt
    }

    // MARK: - A voice

    /// Hands out the playback node, building the whole stack around it if there
    /// is none standing. `onLost` is called — asynchronously, always — when the
    /// stack goes away underneath it.
    ///
    /// Held until `releaseSpeaker`. What the hold does is keep the end of a
    /// dictation press from parking the engine out from under a sentence that is
    /// still being spoken.
    func acquireSpeaker(
        onWillTeardown: ((AVAudioPlayerNode) -> Void)? = nil,
        onLost: @escaping (AVAudioPlayerNode, Bool) -> Void
    ) throws -> Speaker {
        lock.lock()
        defer { lock.unlock() }

        onWillTeardownSpeaker = onWillTeardown
        onSpeakerLost = onLost
        if engine != nil, harnessBuilt != VoiceHarness.shared.isArmed {
            teardownLocked()
        }
        if let engine = engine, let player = player, sessionActive {
            if !engine.isRunning {
                try startLocked(engine)
            }
            speakerHeld = true
            return Speaker(engine: engine, player: player)
        }

        if !VoiceHarness.shared.isArmed {
            let speaker = try openPlaybackOnlyLocked()
            speakerHeld = true
            return speaker
        }

        let timing = TimingLog()
        let opened = try openFreshLocked(
            pressedAt: CFAbsoluteTimeGetCurrent(), timing: timing, needsPlayer: true, sink: nil)
        guard let player = opened.player else {
            teardownLocked()
            throw DictationError("The player node was not built with the audio stack.")
        }
        speakerHeld = true
        return Speaker(engine: opened.engine, player: player)
    }

    /// The voice has stopped. If nobody is holding the microphone either, the
    /// stack is parked the way the end of a hold parks it — the engine paused,
    /// everything else standing — so that the next sentence or the next press
    /// pays 304 ms rather than 1082.
    func releaseSpeaker() {
        lock.lock()
        defer { lock.unlock() }

        speakerHeld = false
        guard !holding, let engine = engine, engine.isRunning else { return }
        engine.pause()
        NSLog("RP-DICT front paused after speaking")
    }

    /// Whether that node is the one this stack is handing out right now.
    ///
    /// A caller that keeps the node between sentences is keeping a pointer into
    /// a graph it does not own, and a teardown cannot tell it so in time — the
    /// teardown holds `lock`, so the notice it sends is asynchronous. This is
    /// the synchronous half of that answer: ask before using it
    /// (docs/pitfall/201).
    /// Re-arms `speakerHeld` for a subsequent turn reusing the already-attached
    /// node so route-change and teardown guards stay active across turns.
    func reclaimSpeaker(_ node: AVAudioPlayerNode) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard engine != nil, player === node, sessionActive else { return false }
        if let engine = engine, !engine.isRunning {
            try? startLocked(engine)
        }
        speakerHeld = true
        return true
    }

    /// Pauses the shared engine for an immediate native lock-screen pause while
    /// preserving the active `speakerHeld` guard for subsequent resume or teardown.
    func pauseSpeakerEngineForRemote(ifStillValid: (() -> Bool)? = nil) {
        lock.lock()
        defer { lock.unlock() }
        if let check = ifStillValid, !check() { return }
        guard !holding, let engine = engine, engine.isRunning else { return }
        engine.pause()
    }

    /// The engine the player is on, for the one question SpeechOut has to ask
    /// before every `play()`: is it running. Nil when there is no stack.
    func speakerEngine() throws -> AVAudioEngine? {
        lock.lock()
        defer { lock.unlock() }
        guard let engine = engine else { return nil }
        if !engine.isRunning {
            try startLocked(engine)
        }
        return engine
    }

    /// Lets go of the microphone at the end of a hold, and keeps it standing for
    /// the next one.
    ///
    /// `keep` is the caller's judgement about its own run: a run whose session
    /// was interrupted or whose route went away says no, because what would be
    /// kept is exactly the thing that just broke. This object overrules it in one
    /// direction only — never into keeping something a notification said was
    /// gone. Returns whether the engine still had a live input before release.
    @discardableResult
    func release(keep: Bool) -> Bool {
        lock.lock()
        defer { lock.unlock() }

        holding = false
        keepMicrophoneInBackground = false
        setSink(nil)
        let lost = lostDuringHold
        lostDuringHold = false
        let hadInput = !lost && engine?.isRunning == true
        guard keep, !lost, let engine = engine else {
            teardownLocked()
            return hadInput
        }
        // The one thing that stops the park: somebody is speaking through this
        // engine. Pausing it would cut the sentence off mid-word, and the
        // speaker's own release does the park when it is done.
        guard !speakerHeld else {
            NSLog("RP-DICT front kept running: the voice is still speaking")
            return hadInput
        }
        // pause(), never stop(): Apple documents stop() as releasing what
        // prepare() allocated, which is the rebuild the next press would then
        // pay for again. The tap stays installed with nothing behind it; buffers
        // that arrive before the next press find a nil sink and are dropped.
        engine.pause()
        NSLog("RP-DICT front paused session=active")
        return hadInput
    }

    /// Voice mode is over. Everything goes, now — the orange indicator has been
    /// lit since the user's first word and it has to go out with the bar that
    /// explained it. Safe to call with nothing standing, and safe to call twice.
    func close() {
        lock.lock()
        defer { lock.unlock() }

        holding = false
        lostDuringHold = false
        guard engine != nil || sessionActive else { return }
        NSLog("RP-DICT front closed")
        teardownLocked()
    }

    // MARK: - What iOS takes back

    /// The three ways the microphone stops being ours without anybody pressing
    /// anything. Registered once, for the life of the process: the stack they
    /// answer for now outlives every run, so a per-run subscription would leave
    /// the parked window uncovered — which is the window that got longer.
    private func observeLifecycle() {
        #if os(iOS)
            let center = NotificationCenter.default
            let session = AVAudioSession.sharedInstance()

            lifecycleObservers.append(
                center.addObserver(
                    forName: AVAudioSession.interruptionNotification, object: session, queue: nil
                ) { [weak self] note in
                    guard
                        let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                        let type = AVAudioSession.InterruptionType(rawValue: raw)
                    else { return }
                    switch type {
                    case .began:
                        self?.lifecycleQueue.async { [weak self] in
                            guard let self = self else { return }
                            self.lock.lock()
                            self.loseLocked("an interruption began", cutActiveUtterance: true)
                            self.lock.unlock()
                            self.deliverLifecycleOnQueue(
                                .interruption(state: "began", shouldResume: false))
                        }
                    case .ended:
                        let optsRaw =
                            (note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt) ?? 0
                        let shouldResume = AVAudioSession.InterruptionOptions(rawValue: optsRaw)
                            .contains(.shouldResume)
                        self?.lifecycleQueue.async { [weak self] in
                            self?.deliverLifecycleOnQueue(
                                .interruption(state: "ended", shouldResume: shouldResume))
                        }
                    @unknown default:
                        break
                    }
                })

            lifecycleObservers.append(
                center.addObserver(
                    forName: AVAudioSession.routeChangeNotification, object: session, queue: nil
                ) { [weak self] note in
                    let reasonRaw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
                    if reasonRaw == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {
                        self?.loseIfPlaybackRouteDisconnected()
                    }
                    self?.loseIfInputRouteWentAway()
                })

            // A locked screen backgrounds the app and takes the input route with it
            // without ever posting an interruption (docs/pitfall/162). It is also
            // the app switcher, and either way a kept engine is about to be one iOS
            // has stopped feeding — with the indicator still lit over it.
            lifecycleObservers.append(
                center.addObserver(
                    forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil
                ) { [weak self] _ in
                    self?.loseIfBackgroundTakesMicrophone()
                })
        #elseif os(macOS)
            let center = NSWorkspace.shared.notificationCenter
            lifecycleObservers.append(
                center.addObserver(
                    forName: NSWorkspace.willSleepNotification, object: nil, queue: nil
                ) { [weak self] _ in
                    self?.lose("the Mac is going to sleep")
                })
        #endif
    }

    func setLifecycleHandler(_ cb: @escaping (PlayheadEvent) -> Void) {
        lock.lock()
        onAudioLifecycle = cb
        lock.unlock()
    }

    private func deliverLifecycleOnQueue(_ event: PlayheadEvent) {
        lock.lock()
        let cb = onAudioLifecycle
        lock.unlock()
        cb?(event)
    }

    private func lose(_ why: String) {
        lifecycleQueue.async { [weak self] in
            guard let self = self else { return }
            self.lock.lock()
            defer { self.lock.unlock() }
            self.loseLocked(why)
        }
    }

    /// An empty input route is the microphone going away, and on a locked screen
    /// it is the only notice given (docs/pitfall/162).
    ///
    /// The route is re-read here rather than taken from the notification: it also
    /// changes on the way in, while the session is being configured, and it is
    /// legitimately empty for part of that. By the time this runs, whoever was
    /// building has finished and the route is whatever it settled on.
    #if os(iOS)
        private func loseIfBackgroundTakesMicrophone() {
            lifecycleQueue.async { [weak self] in
                guard let self = self else { return }
                self.lock.lock()
                defer { self.lock.unlock() }
                if self.playbackOnlyBuilt || self.keepMicrophoneInBackground {
                    NSLog(
                        "RP-DICT background keep active (playbackOnly=%d keepMic=%d)",
                        self.playbackOnlyBuilt ? 1 : 0,
                        self.keepMicrophoneInBackground ? 1 : 0)
                    return
                }
                self.loseLocked("the app left the screen")
            }
        }

        private func loseIfPlaybackRouteDisconnected() {
            lifecycleQueue.async { [weak self] in
                guard let self = self else { return }
                self.lock.lock()
                let shouldPause = self.speakerHeld
                if shouldPause {
                    self.loseLocked("headphones unplugged", cutActiveUtterance: true)
                }
                self.lock.unlock()
                if shouldPause {
                    self.deliverLifecycleOnQueue(.routePause(reason: "headphones-unplugged"))
                }
            }
        }

        private func loseIfInputRouteWentAway() {
            lifecycleQueue.async { [weak self] in
                guard let self = self else { return }
                self.lock.lock()
                defer { self.lock.unlock() }
                // A bench or playback-only stack runs under `.playback`, which has no input route at all.
                guard !self.harnessBuilt, !self.playbackOnlyBuilt,
                    AVAudioSession.sharedInstance().currentRoute.inputs.isEmpty
                else { return }
                if self.keepMicrophoneInBackground {
                    NSLog("RP-DICT input route empty during background-kept duplex")
                }
                self.loseLocked("the input route went away")
            }
        }
    #endif

    private func loseLocked(_ why: String, cutActiveUtterance: Bool = false) {
        if holding {
            // A run has the microphone and owns its own teardown — it hears the
            // same interruption and the same route change and stops itself. All
            // this may do is refuse the keep, so the release that follows does
            // not park something iOS has already taken.
            guard !lostDuringHold else { return }
            lostDuringHold = true
            NSLog("RP-DICT front will not keep this hold's microphone: %@", why)
            return
        }
        guard engine != nil || sessionActive else { return }
        NSLog("RP-DICT front let a parked microphone go: %@", why)
        teardownLocked(cutActiveUtterance: cutActiveUtterance)
    }

    // MARK: - The indicator probe

    /// Stops the audio stack at one step and stays there until something else
    /// is asked for. Nothing is transcribed, nothing is emitted and no audio is
    /// kept; the answer comes from the status bar of the phone in someone's
    /// hand.
    ///
    /// Always torn down first, so each stage is entered from nothing and the
    /// indicator's state is the state of that stage and not of its predecessor.
    /// Configured the way a hold configures itself — `.playAndRecord`,
    /// `.voiceChat`, voice processing on — because the question is about what
    /// this app does, not about what is cheapest.
    func setIndicatorProbe(_ wanted: IndicatorStage) throws -> IndicatorProbeState {
        lock.lock()
        defer { lock.unlock() }

        teardownLocked()
        holding = false
        lostDuringHold = false
        // Both set before the early return below, so that asking for `off`
        // counts. That call tears the stack down like every other one, which is
        // exactly why "put it back on Off" cannot be what a press waits for: the
        // engine a voice mode was keeping is gone by then either way.
        probeEverSet = true
        probeTouchedSinceHold = true
        sinkLock.lock()
        probeBuffers = 0
        probeLevel = 0
        sinkLock.unlock()
        guard wanted != .off else {
            NSLog("RP-DICT probe off")
            return stateLocked()
        }

        // Nobody releases a probe the way a run releases a hold, so anything
        // half-configured has to be cleaned up here or it stays that way.
        do {
            try configureSessionLocked()
        } catch {
            teardownLocked()
            throw error
        }
        if wanted == .session {
            stage = wanted
            NSLog("RP-DICT probe %@ session=active", wanted.rawValue)
            return stateLocked()
        }

        let engine = AVAudioEngine()
        self.engine = engine
        let input = engine.inputNode
        do {
            try input.setVoiceProcessingEnabled(true)
        } catch {
            teardownLocked()
            throw DictationError(
                "The microphone could not be prepared: \(DictationError.describe(error))")
        }
        let hardwareFormat = input.outputFormat(forBus: 0)

        if wanted != .engine {
            // The stage is captured here rather than read from the field, so the
            // audio thread never touches the state machine's lock.
            let reading = wanted == .recording
            setSink { [weak self] buffer, _ in
                self?.countProbeBuffer(buffer, reading: reading)
            }
            input.installTap(onBus: 0, bufferSize: 4096, format: hardwareFormat) {
                [weak self] buffer, _ in
                self?.deliver(buffer)
            }
            tapInstalled = true
        }

        engine.prepare()
        do {
            try startLocked(engine)
        } catch {
            teardownLocked()
            throw error
        }

        stage = wanted
        NSLog(
            "RP-DICT probe %@ engine=running tap=%d microphone=%@",
            wanted.rawValue, tapInstalled ? 1 : 0, describeFormat(hardwareFormat))
        return stateLocked()
    }

    /// Where the probe is standing, as a press records it. `never` and `off`
    /// leave the same audio stack behind and are not the same answer: one of
    /// them means somebody parked the microphone during this run of the app and
    /// put it back, which is worth being able to see in the file afterwards.
    private func probeStageNameLocked() -> String {
        probeEverSet ? stage.rawValue : "never"
    }

    /// What the probe is doing right now, as the plugin answers it. Counts and a
    /// level; there is no path from here to anything the user said.
    private func stateLocked() -> IndicatorProbeState {
        sinkLock.lock()
        let buffers = probeBuffers
        let level = probeLevel
        sinkLock.unlock()
        #if os(iOS)
            let inputs = AVAudioSession.sharedInstance().currentRoute.inputs.map {
                $0.portType.rawValue
            }.joined(separator: ", ")
        #else
            let inputs = (engine?.outputNode.outputFormat(forBus: 0).sampleRate ?? 0) > 0
                ? "default" : ""
        #endif
        return IndicatorProbeState(
            stage: stage.rawValue,
            sessionActive: sessionActive,
            engineRunning: engine?.isRunning ?? false,
            tapInstalled: tapInstalled,
            buffers: buffers,
            level: Double(level),
            inputs: inputs)
    }

    private func countProbeBuffer(_ buffer: AVAudioPCMBuffer, reading: Bool) {
        sinkLock.lock()
        probeBuffers += 1
        sinkLock.unlock()
        guard reading else { return }
        // Touch the samples, so that "recording" differs from "tapped" by more
        // than a name: the audio is read and then dropped. The result is stored
        // because an unread computation is one the optimiser may delete, and
        // because a level is the one number that shows the buffers are real.
        guard let channels = buffer.floatChannelData, buffer.frameLength > 0 else { return }
        let frames = Int(buffer.frameLength)
        let samples = channels[0]
        var sum: Float = 0
        for index in 0..<frames {
            let value = samples[index]
            sum += value * value
        }
        let rms = (sum / Float(frames)).squareRoot()
        sinkLock.lock()
        probeLevel = rms
        sinkLock.unlock()
    }

    // MARK: - Session

    /// `.voiceChat` is the mode the voice-processing unit wants.
    /// `.defaultToSpeaker` is what puts playback on the speaker when there is
    /// nothing better, which is the echo the unit is there to cancel.
    ///
    /// `.allowBluetooth` is the only way a paired headset hears anything, and it
    /// costs both directions. Measured on the phone, with a headset connected,
    /// six sets of options on one session (the survey in SpeechProbe):
    ///
    ///   options                     out                 in                rate
    ///   .defaultToSpeaker           Speaker             built-in mic      48000
    ///   .allowBluetooth             BluetoothHFP        BluetoothHFP      16000
    ///   .allowBluetoothA2DP         Receiver            built-in mic      48000
    ///   .allowBluetoothA2DP+speaker Speaker             built-in mic      48000
    ///
    /// Without `.allowBluetooth` the headset is not even in `availableInputs`.
    /// A2DP is not an option here and the mode is not why: `.default` and
    /// `.videoChat` do the same. What A2DP cannot coexist with is a category
    /// that records — under `.playAndRecord` iOS does not offer the A2DP port at
    /// all, and the Bluetooth option only decides between the receiver and the
    /// speaker. So it is 48 kHz out of the speaker with a silent headset, or
    /// 16 kHz narrowband both ways through the headset. The project decided for
    /// the headset: hearing nothing is worse than hearing something muffled.
    /// Voice processing came up on every one of the six, so it is not what
    /// constrains this.
    private func configureSessionLocked() throws {
        #if os(iOS)
            let session = AVAudioSession.sharedInstance()
            do {
                try session.setCategory(
                    .playAndRecord, mode: .voiceChat,
                    options: [.defaultToSpeaker, .allowBluetooth])
            } catch {
                throw DictationError(
                    "The microphone is in use by something else: \(DictationError.describe(error))")
            }

            do {
                try session.setActive(true)
            } catch {
                throw DictationError(
                    "The microphone is in use by something else: \(DictationError.describe(error))")
            }
        #endif
        sessionActive = true
    }

    // MARK: - Engine

    private func startLocked(_ engine: AVAudioEngine) throws {
        do {
            try engine.start()
        } catch {
            // 561145187 is '!rec': iOS has refused to start recording since 12.4
            // unless the app is in the foreground (docs/33).
            let ns = error as NSError
            let hint =
                ns.code == 561145187
                ? " Reading Partner has to be on screen to dictate." : ""
            throw DictationError(
                "The microphone would not start: \(DictationError.describe(error)).\(hint)")
        }

        // start() can return without an error and leave the engine stopped: a
        // graph whose formats disagree with the hardware is reconfigured out
        // from under it on the way up. That silence was once reported as a
        // healthy 45-second run (docs/pitfall/132).
        guard engine.isRunning else {
            // The player's edge is named too. Attaching one adds exactly one new
            // way for this assertion to fire — a playback format the output
            // chain will not accept — and it fires as this same silence.
            let playing =
                player != nil
                ? " The player is connected at \(describeFormat(SpeechOut.playbackFormat))."
                : ""
            #if os(iOS)
                let sessionRate = AVAudioSession.sharedInstance().sampleRate
            #else
                let sessionRate = engine.outputNode.outputFormat(forBus: 0).sampleRate
            #endif
            throw DictationError(
                "The microphone stopped as it started. The output chain accepts "
                    + "\(describeFormat(engine.outputNode.inputFormat(forBus: 0))) while its "
                    + "hardware is \(describeFormat(engine.outputNode.outputFormat(forBus: 0))) "
                    + "and the session runs at \(sessionRate) Hz."
                    + playing)
        }
    }

    /// Back to nothing: no tap, no engine, no active session. Called with `lock`
    /// held.
    private func teardownLocked(cutActiveUtterance: Bool = false) {
        setSink(nil)
        stage = .off
        let oldPlayer = player
        let willTeardown = onWillTeardownSpeaker
        let onLost = onSpeakerLost
        if let oldPlayer = oldPlayer {
            willTeardown?(oldPlayer)
        }
        if let engine = engine {
            if tapInstalled {
                engine.inputNode.removeTap(onBus: 0)
            }
            // Taps off, player stopped, engine stopped — and no detaching.
            // `AVAudioEngineGraph::RemoveNode` raises an Objective-C exception,
            // and an ObjC exception in Swift is an abort rather than an error,
            // which is how a teardown took the whole process with it twice
            // (docs/pitfall/199).
            player?.removeTap(onBus: 0)
            harnessMixer?.removeTap(onBus: 0)
            player?.stop()
            if engine.isRunning {
                engine.stop()
            }
            // And then nothing detaches it. Stopping the engine first was not
            // enough: the same abort came back on a device run, in the same
            // frame — `AVAudioEngineGraph::RemoveNode` raised again with the
            // engine already stopped (docs/pitfall/199). The detach was never
            // needed. The engine is dropped three lines below, and it takes its
            // whole graph with it; a node that outlives nothing does not have to
            // be removed from a graph that is about to stop existing.
        }
        if harnessBuilt {
            VoiceHarness.shared.stopFeeding()
        }
        harnessBuilt = false
        playbackOnlyBuilt = false
        keepMicrophoneInBackground = false
        harnessMixer = nil
        player = nil
        speakerHeld = false
        tapInstalled = false
        self.engine = nil
        format = nil
        if sessionActive {
            #if os(iOS)
                do {
                    try AVAudioSession.sharedInstance().setActive(
                        false, options: [.notifyOthersOnDeactivation])
                } catch {
                    NSLog("RP-DICT deactivate failed: %@", DictationError.describe(error))
                }
            #endif
            sessionActive = false
        }

        // Never synchronously: `lock` is held right now and the answer to being
        // lost is a call back into this object.
        if let oldPlayer = oldPlayer, let onLost = onLost {
            DispatchQueue.global().async { onLost(oldPlayer, cutActiveUtterance) }
        }
    }

    // MARK: - The audio thread

    private func setSink(_ value: Sink?) {
        sinkLock.lock()
        sink = value
        sinkLock.unlock()
    }

    /// The tap, and the only thing the audio thread runs. The lock is held for a
    /// pointer read and released before the call, so nothing on this thread can
    /// be waiting on the audio stack while the audio stack waits on it.
    private func deliver(_ buffer: AVAudioPCMBuffer, at time: AVAudioTime? = nil) {
        sinkLock.lock()
        let target = sink
        sinkLock.unlock()
        target?(buffer, time)
    }
}
