// Short-term iOS background keepalive for active AI turns and delegated runs.
//
// Layer 1: UIApplication.beginBackgroundTask — gives ~30 s when switching away.
// Layer 2: iOS 26 BGContinuedProcessingTask — lets explicitly user-initiated
// foreground work keep running longer with system-managed progress UI.
//
// Both completion hooks (UIKit expirationHandler and BGTask expirationHandler)
// can fire off the main queue and must end the OS token synchronously and at
// most once, so each token lives behind a locked one-shot slot.

#if os(iOS)
import BackgroundTasks
import Foundation
import Tauri
import UIKit

private struct BeginArgs: Decodable {
    let title: String
    let subtitle: String?
    let userInitiated: Bool
}

private struct UpdateArgs: Decodable {
    let title: String
    let subtitle: String?
}

private struct KeepaliveStatus: Encodable {
    let active: Bool
    let mode: String
    let bgTaskActive: Bool
    let continuedActive: Bool
    let continuedPending: Bool
    var continuedError: String? = nil
    var remainingSeconds: Double? = nil
    let expiredCount: Int
    var error: String? = nil
}

/// Thread-safe one-shot holder for a UIBackgroundTaskIdentifier.
private final class BgTaskSlot {
    private let lock = NSLock()
    private var identifier: UIBackgroundTaskIdentifier = .invalid
    private var expiredBeforeSet = false

    var isActive: Bool {
        lock.lock()
        defer { lock.unlock() }
        return identifier != .invalid
    }

    /// Store a newly acquired token. If expiration already fired before `set`
    /// ran, end the token immediately and return false.
    func set(_ newId: UIBackgroundTaskIdentifier) -> Bool {
        guard newId != .invalid else { return false }
        var toEnd: UIBackgroundTaskIdentifier = .invalid
        lock.lock()
        if expiredBeforeSet {
            toEnd = newId
        } else {
            toEnd = identifier
            identifier = newId
        }
        lock.unlock()
        if toEnd != .invalid {
            UIApplication.shared.endBackgroundTask(toEnd)
        }
        return !expiredBeforeSet
    }

    /// End the currently held token synchronously and at most once. Returns
    /// true when this call actually ended a live token.
    @discardableResult
    func endCurrent() -> Bool {
        lock.lock()
        let id = identifier
        if id == .invalid {
            expiredBeforeSet = true
            lock.unlock()
            return false
        }
        identifier = .invalid
        lock.unlock()
        UIApplication.shared.endBackgroundTask(id)
        return true
    }
}

/// Thread-safe one-shot wrapper around iOS 26 BGContinuedProcessingTask.
@available(iOS 26.0, *)
private final class ContinuedTaskSlot {
    private let lock = NSLock()
    private let task: BGContinuedProcessingTask
    private var completed = false

    init(task: BGContinuedProcessingTask) {
        self.task = task
    }

    var isCompleted: Bool {
        lock.lock()
        defer { lock.unlock() }
        return completed
    }

    func update(title: String, subtitle: String, bumpProgress: Bool) {
        lock.lock()
        let done = completed
        lock.unlock()
        guard !done else { return }
        if bumpProgress {
            let next = min(Int64(95), max(task.progress.completedUnitCount + 5, Int64(10)))
            task.progress.completedUnitCount = next
        }
        task.updateTitle(title, subtitle: subtitle)
    }

    func tickProgress() {
        lock.lock()
        let done = completed
        lock.unlock()
        guard !done else { return }
        if task.progress.completedUnitCount < 95 {
            task.progress.completedUnitCount = min(Int64(95), task.progress.completedUnitCount + 2)
        }
    }

    /// Call `setTaskCompleted(success:)` synchronously and at most once.
    @discardableResult
    func complete(success: Bool) -> Bool {
        lock.lock()
        guard !completed else {
            lock.unlock()
            return false
        }
        completed = true
        lock.unlock()
        if success {
            task.progress.completedUnitCount = task.progress.totalUnitCount
        }
        task.setTaskCompleted(success: success)
        return true
    }
}

private let defaultTitle = "Lumen is working"
private let defaultSubtitle = "Working in background..."

class BackgroundKeepalivePlugin: Tauri.Plugin {
    private let continuedIdentifier = "\(Bundle.main.bundleIdentifier ?? "com.xinyuan.readingpartner").ai.active"

    // Main-queue state.
    private var active = false
    private var wantContinued = false
    private var currentTitle = defaultTitle
    private var currentSubtitle = defaultSubtitle
    private var bgTaskSlot: BgTaskSlot?
    private var continuedRegistered = false
    private var continuedPending = false
    private var continuedSlotBox: AnyObject?
    private var continuedError: String?
    private var expiredCount = 0
    private var backgroundEnteredAt: Date?
    private var progressTimer: DispatchSourceTimer?
    private var observers: [NSObjectProtocol] = []

    override init() {
        super.init()
        let center = NotificationCenter.default
        observers.append(
            center.addObserver(
                forName: UIApplication.didEnterBackgroundNotification,
                object: nil,
                queue: .main
            ) { [weak self] _ in
                self?.handleEnteredBackground()
            }
        )
        observers.append(
            center.addObserver(
                forName: UIApplication.willEnterForegroundNotification,
                object: nil,
                queue: .main
            ) { [weak self] _ in
                self?.handleEnteredForeground()
            }
        )

        if #available(iOS 26.0, *) {
            let ok = BGTaskScheduler.shared.register(
                forTaskWithIdentifier: continuedIdentifier,
                using: DispatchQueue.main
            ) { [weak self] task in
                self?.handleContinuedLaunch(task)
            }
            continuedRegistered = ok
            NSLog("RP-KEEPALIVE iOS register(%@) -> %d", continuedIdentifier, ok ? 1 : 0)
            if !ok {
                continuedError = "BGTaskScheduler.register returned false"
            }
        }
    }

    deinit {
        progressTimer?.cancel()
        progressTimer = nil
        for observer in observers {
            NotificationCenter.default.removeObserver(observer)
        }
    }

    @objc(begin:)
    public func begin(_ invoke: Tauri.Invoke) {
        let args: BeginArgs
        do {
            args = try invoke.parseArgs(BeginArgs.self)
        } catch {
            invoke.resolve(KeepaliveStatus(
                active: false,
                mode: "error",
                bgTaskActive: false,
                continuedActive: false,
                continuedPending: false,
                expiredCount: 0,
                error: "The arguments did not parse: \(error)"
            ))
            return
        }

        DispatchQueue.main.async {
            self.active = true
            self.currentTitle = BackgroundKeepalivePlugin.clean(args.title, fallback: defaultTitle)
            self.currentSubtitle = BackgroundKeepalivePlugin.clean(args.subtitle, fallback: defaultSubtitle)
            self.wantContinued = self.wantContinued || args.userInitiated

            self.ensureBgTask()

            if args.userInitiated {
                self.startOrUpdateContinued()
            }

            let status = self.currentStatus()
            NSLog(
                "RP-KEEPALIVE iOS begin userInitiated=%d mode=%@ bgTask=%d continued=%d pending=%d err=%@",
                args.userInitiated ? 1 : 0,
                status.mode,
                status.bgTaskActive ? 1 : 0,
                status.continuedActive ? 1 : 0,
                status.continuedPending ? 1 : 0,
                status.continuedError ?? "none"
            )
            invoke.resolve(status)
        }
    }

    @objc(update:)
    public func update(_ invoke: Tauri.Invoke) {
        let args: UpdateArgs
        do {
            args = try invoke.parseArgs(UpdateArgs.self)
        } catch {
            DispatchQueue.main.async {
                var status = self.currentStatus()
                status.error = "The arguments did not parse: \(error)"
                invoke.resolve(status)
            }
            return
        }

        DispatchQueue.main.async {
            self.currentTitle = BackgroundKeepalivePlugin.clean(args.title, fallback: self.currentTitle)
            self.currentSubtitle = BackgroundKeepalivePlugin.clean(args.subtitle, fallback: self.currentSubtitle)
            if #available(iOS 26.0, *), let slot = self.continuedSlotBox as? ContinuedTaskSlot {
                slot.update(title: self.currentTitle, subtitle: self.currentSubtitle, bumpProgress: true)
            }
            invoke.resolve(self.currentStatus())
        }
    }

    @objc(end:)
    public func end(_ invoke: Tauri.Invoke) {
        DispatchQueue.main.async {
            self.active = false
            self.wantContinued = false
            self.stopProgressTimer()

            self.bgTaskSlot?.endCurrent()
            self.bgTaskSlot = nil

            if #available(iOS 26.0, *) {
                if let slot = self.continuedSlotBox as? ContinuedTaskSlot {
                    slot.complete(success: true)
                    self.continuedSlotBox = nil
                }
                if self.continuedPending {
                    BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: self.continuedIdentifier)
                    self.continuedPending = false
                }
            }

            let status = self.currentStatus()
            NSLog("RP-KEEPALIVE iOS end expired=%d", status.expiredCount)
            invoke.resolve(status)
        }
    }

    @objc(status:)
    public func status(_ invoke: Tauri.Invoke) {
        DispatchQueue.main.async {
            invoke.resolve(self.currentStatus())
        }
    }

    private func handleEnteredBackground() {
        backgroundEnteredAt = Date()
        let status = currentStatus()
        NSLog(
            "RP-KEEPALIVE iOS entered background active=%d bgTask=%d continued=%d pending=%d remaining=%@",
            status.active ? 1 : 0,
            status.bgTaskActive ? 1 : 0,
            status.continuedActive ? 1 : 0,
            status.continuedPending ? 1 : 0,
            status.remainingSeconds.map { String(format: "%.1fs", $0) } ?? "n/a"
        )
    }

    private func handleEnteredForeground() {
        let away = backgroundEnteredAt.map { Date().timeIntervalSince($0) }
        backgroundEnteredAt = nil
        if active {
            // Refresh the ~30s UIKit token so the next trip to background starts fresh.
            bgTaskSlot?.endCurrent()
            bgTaskSlot = nil
            ensureBgTask()
            if wantContinued {
                startOrUpdateContinued()
            }
        }
        let status = currentStatus()
        NSLog(
            "RP-KEEPALIVE iOS entered foreground active=%d away=%@ bgTask=%d continued=%d",
            status.active ? 1 : 0,
            away.map { String(format: "%.1fs", $0) } ?? "n/a",
            status.bgTaskActive ? 1 : 0,
            status.continuedActive ? 1 : 0
        )
    }

    private func ensureBgTask() {
        if let existing = bgTaskSlot, existing.isActive {
            return
        }
        let slot = BgTaskSlot()
        let token = UIApplication.shared.beginBackgroundTask(withName: "LumenAI") { [weak self, weak slot] in
            guard let ended = slot?.endCurrent(), ended else { return }
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.expiredCount += 1
                if self.bgTaskSlot === slot {
                    self.bgTaskSlot = nil
                }
                NSLog("RP-KEEPALIVE iOS bgTask expired count=%d", self.expiredCount)
            }
        }
        if slot.set(token) {
            bgTaskSlot = slot
        } else {
            bgTaskSlot = nil
        }
    }

    private func startOrUpdateContinued() {
        if #available(iOS 26.0, *) {
            if let slot = continuedSlotBox as? ContinuedTaskSlot, !slot.isCompleted {
                slot.update(title: currentTitle, subtitle: currentSubtitle, bumpProgress: false)
                return
            }
            guard !continuedPending,
                  continuedRegistered,
                  UIApplication.shared.applicationState == .active
            else {
                return
            }
            let request = BGContinuedProcessingTaskRequest(
                identifier: continuedIdentifier,
                title: currentTitle,
                subtitle: currentSubtitle
            )
            request.strategy = .fail
            do {
                try BGTaskScheduler.shared.submit(request)
                continuedPending = true
                continuedError = nil
                NSLog("RP-KEEPALIVE iOS continued submitted (%@)", continuedIdentifier)
            } catch {
                continuedError = error.localizedDescription
                NSLog("RP-KEEPALIVE iOS continued submit failed: %@", error.localizedDescription)
            }
        }
    }

    @available(iOS 26.0, *)
    private func handleContinuedLaunch(_ task: BGTask) {
        guard let continued = task as? BGContinuedProcessingTask else {
            task.setTaskCompleted(success: false)
            return
        }
        continuedPending = false
        guard active else {
            continued.setTaskCompleted(success: true)
            return
        }
        let slot = ContinuedTaskSlot(task: continued)
        continuedSlotBox = slot
        continued.progress.totalUnitCount = 100
        continued.progress.completedUnitCount = 5
        continued.updateTitle(currentTitle, subtitle: currentSubtitle)

        continued.expirationHandler = { [weak self, weak slot] in
            guard let ended = slot?.complete(success: false), ended else { return }
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.expiredCount += 1
                self.stopProgressTimer()
                if self.continuedSlotBox === slot {
                    self.continuedSlotBox = nil
                }
                NSLog("RP-KEEPALIVE iOS continued expired (%@)", self.continuedIdentifier)
            }
        }

        startProgressTimer(for: slot)
        NSLog("RP-KEEPALIVE iOS continued launched (%@)", continuedIdentifier)
    }

    @available(iOS 26.0, *)
    private func startProgressTimer(for slot: ContinuedTaskSlot) {
        stopProgressTimer()
        let timer = DispatchSource.makeTimerSource(queue: .main)
        timer.schedule(deadline: .now() + 5, repeating: 5)
        timer.setEventHandler { [weak self, weak slot] in
            guard let self = self, let slot = slot, self.active, self.continuedSlotBox === slot else {
                self?.stopProgressTimer()
                return
            }
            slot.tickProgress()
        }
        progressTimer = timer
        timer.resume()
    }

    private func stopProgressTimer() {
        progressTimer?.cancel()
        progressTimer = nil
    }

    private func currentStatus() -> KeepaliveStatus {
        let bgActive = bgTaskSlot?.isActive == true
        var continuedActive = false
        if #available(iOS 26.0, *) {
            continuedActive = (continuedSlotBox as? ContinuedTaskSlot).map { !$0.isCompleted } ?? false
        }
        let rem = UIApplication.shared.backgroundTimeRemaining
        let remaining: Double? = (rem.isFinite && rem >= 0 && rem < 86_400) ? rem : nil
        let mode: String
        if continuedActive {
            mode = "ios-continued"
        } else if bgActive {
            mode = "ios-bg-task"
        } else {
            mode = "inactive"
        }
        return KeepaliveStatus(
            active: active && (bgActive || continuedActive || continuedPending),
            mode: mode,
            bgTaskActive: bgActive,
            continuedActive: continuedActive,
            continuedPending: continuedPending,
            continuedError: continuedError,
            remainingSeconds: remaining,
            expiredCount: expiredCount,
            error: nil
        )
    }

    private static func clean(_ value: String?, fallback: String) -> String {
        let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? fallback : trimmed
    }
}

@_cdecl("init_plugin_background_keepalive")
func initPlugin() -> Tauri.Plugin {
    return BackgroundKeepalivePlugin()
}
#endif
