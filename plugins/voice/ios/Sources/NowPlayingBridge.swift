import Foundation

#if os(iOS)
    import MediaPlayer
#endif

/// Playback progress, lock-screen remote control, and interruption events emitted
/// on the `"playhead"` plugin event stream alongside the existing `"speech"` stream.
struct PlayheadEvent: Encodable {
    let kind: String
    let utterance: UInt64?
    let index: Int?
    let startsInMs: Double?
    let durationMs: Double?
    let complete: Bool?
    let action: String?
    let state: String?
    let shouldResume: Bool?
    let reason: String?

    static func scheduled(
        utterance: UInt64, index: Int, startsInMs: Double, durationMs: Double, complete: Bool
    ) -> PlayheadEvent {
        PlayheadEvent(
            kind: "scheduled", utterance: utterance, index: index,
            startsInMs: startsInMs, durationMs: durationMs, complete: complete,
            action: nil, state: nil, shouldResume: nil, reason: nil)
    }

    static func played(utterance: UInt64, index: Int) -> PlayheadEvent {
        PlayheadEvent(
            kind: "played", utterance: utterance, index: index,
            startsInMs: nil, durationMs: nil, complete: true,
            action: nil, state: nil, shouldResume: nil, reason: nil)
    }

    static func remote(_ action: String) -> PlayheadEvent {
        PlayheadEvent(
            kind: "remote", utterance: nil, index: nil,
            startsInMs: nil, durationMs: nil, complete: nil,
            action: action, state: nil, shouldResume: nil, reason: nil)
    }

    static func interruption(state: String, shouldResume: Bool) -> PlayheadEvent {
        PlayheadEvent(
            kind: "interruption", utterance: nil, index: nil,
            startsInMs: nil, durationMs: nil, complete: nil,
            action: nil, state: state, shouldResume: shouldResume, reason: nil)
    }

    static func routePause(reason: String) -> PlayheadEvent {
        PlayheadEvent(
            kind: "route-pause", utterance: nil, index: nil,
            startsInMs: nil, durationMs: nil, complete: nil,
            action: nil, state: nil, shouldResume: nil, reason: reason)
    }

    static func ended(utterance: UInt64, reason: String) -> PlayheadEvent {
        PlayheadEvent(
            kind: "ended", utterance: utterance, index: nil,
            startsInMs: nil, durationMs: nil, complete: nil,
            action: nil, state: nil, shouldResume: nil, reason: reason)
    }
}

struct NowPlayingArgs: Decodable {
    let title: String?
    let subtitle: String?
    let playing: Bool
    let rate: Double?
    let elapsedMs: Double?
    let durationMs: Double?
}

struct PauseResumeArgs: Decodable {
    let utterance: UInt64?
}

struct PauseResumeReply: Encodable {
    let ok: Bool
}

#if os(iOS)
    final class NowPlayingBridge {
        static let shared = NowPlayingBridge()

        private let lock = NSLock()
        private var onRemote: ((String) -> Void)?
        private var commandsInstalled = false
        private var lastRate: Double = 1.0

        private init() {}

        func setRemoteHandler(_ cb: @escaping (String) -> Void) {
            lock.lock()
            onRemote = cb
            lock.unlock()
        }

        private func emitRemote(_ action: String) {
            lock.lock()
            let cb = onRemote
            lock.unlock()
            cb?(action)
        }

        func update(_ args: NowPlayingArgs) {
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                self.installCommandsIfNeeded()
                let cleanTitle = args.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                let center = MPRemoteCommandCenter.shared()
                let enabled = !cleanTitle.isEmpty
                center.playCommand.isEnabled = enabled
                center.pauseCommand.isEnabled = enabled
                center.togglePlayPauseCommand.isEnabled = enabled
                center.nextTrackCommand.isEnabled = enabled
                center.previousTrackCommand.isEnabled = enabled

                guard enabled else {
                    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
                    return
                }

                var info: [String: Any] = [
                    MPMediaItemPropertyTitle: cleanTitle,
                ]
                if let sub = args.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines),
                    !sub.isEmpty
                {
                    info[MPMediaItemPropertyArtist] = sub
                }
                let rate = args.rate ?? 1.0
                self.lastRate = rate
                info[MPNowPlayingInfoPropertyPlaybackRate] = args.playing ? rate : 0.0
                info[MPNowPlayingInfoPropertyDefaultPlaybackRate] = rate
                if let elapsedMs = args.elapsedMs, elapsedMs.isFinite {
                    info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = max(0, elapsedMs / 1000.0)
                }
                if let durationMs = args.durationMs, durationMs.isFinite, durationMs > 0 {
                    info[MPMediaItemPropertyPlaybackDuration] = durationMs / 1000.0
                }
                MPNowPlayingInfoCenter.default().nowPlayingInfo = info
            }
        }

        func setPlaybackState(playing: Bool) {
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                var info = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
                guard !info.isEmpty else { return }
                info[MPNowPlayingInfoPropertyPlaybackRate] = playing ? self.lastRate : 0.0
                MPNowPlayingInfoCenter.default().nowPlayingInfo = info
            }
        }

        private func installCommandsIfNeeded() {
            guard !commandsInstalled else { return }
            commandsInstalled = true
            let center = MPRemoteCommandCenter.shared()
            center.playCommand.addTarget { [weak self] _ in
                self?.emitRemote("play")
                return .success
            }
            center.pauseCommand.addTarget { [weak self] _ in
                self?.emitRemote("pause")
                return .success
            }
            center.togglePlayPauseCommand.addTarget { [weak self] _ in
                self?.emitRemote("toggle")
                return .success
            }
            center.nextTrackCommand.addTarget { [weak self] _ in
                self?.emitRemote("next")
                return .success
            }
            center.previousTrackCommand.addTarget { [weak self] _ in
                self?.emitRemote("previous")
                return .success
            }
        }
    }
#endif
