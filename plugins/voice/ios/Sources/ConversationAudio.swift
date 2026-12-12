import AVFoundation
import Foundation

/// The optional microphone slice for a detector-confirmed user turn. Only a
/// short history is kept while listening. The candidate starts at the duck so
/// that waiting for confirmation does not lose the first words. A resume or a
/// discontinuity drops it. All positions share the tap's source-frame clock.
final class ConversationAudio {
    private static let outputRate = 16_000
    fileprivate static let maxSeconds = 30
    private static let preRollMs: Double = 250
    private static let historySeconds = 0.65
    private static let tailMs: Double = 96

    fileprivate struct Chunk {
        let start: Int
        let samples: [Float]
        var end: Int { start + samples.count }
    }

    struct Clip {
        fileprivate let sampleRate: Double
        fileprivate let frames: Range<Int>
        fileprivate let chunks: [Chunk]

        /// All resampling and encoding stays off the microphone callback and
        /// off the playback queue. The converter sees only samples in `frames`.
        func wavBase64() -> String? {
            guard let inputFormat = AVAudioFormat(
                commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, channels: 1,
                interleaved: false),
                let input = AVAudioPCMBuffer(
                    pcmFormat: inputFormat, frameCapacity: AVAudioFrameCount(min(frames.count, 8192))),
                let samples = input.floatChannelData?[0],
                let outputFormat = AVAudioFormat(
                    commonFormat: .pcmFormatInt16, sampleRate: Double(ConversationAudio.outputRate),
                    channels: 1, interleaved: false),
                let converter = AVAudioConverter(from: inputFormat, to: outputFormat)
            else { return nil }

            let expected = min(
                ConversationAudio.outputRate * ConversationAudio.maxSeconds,
                Int((Double(frames.count) * outputFormat.sampleRate / sampleRate).rounded(.down)))
            guard expected > 0, let output = AVAudioPCMBuffer(
                pcmFormat: outputFormat, frameCapacity: AVAudioFrameCount(expected + 256))
            else { return nil }

            converter.primeMethod = .none
            var error: NSError?
            var next = frames.lowerBound
            var chunkIndex = 0
            let status = converter.convert(to: output, error: &error) { requested, outStatus in
                let count = min(Int(requested), Int(input.frameCapacity), frames.upperBound - next)
                guard count > 0 else {
                    outStatus.pointee = .endOfStream
                    return nil
                }
                var written = 0
                while written < count, chunkIndex < chunks.count {
                    let chunk = chunks[chunkIndex]
                    guard chunk.start <= next else { break }
                    if chunk.end <= next {
                        chunkIndex += 1
                        continue
                    }
                    let taking = min(count - written, chunk.end - next)
                    chunk.samples.withUnsafeBufferPointer { source in
                        if let base = source.baseAddress {
                            samples.advanced(by: written).update(
                                from: base.advanced(by: next - chunk.start), count: taking)
                        }
                    }
                    written += taking
                    next += taking
                }
                guard written == count else {
                    outStatus.pointee = .endOfStream
                    return nil
                }
                input.frameLength = AVAudioFrameCount(count)
                outStatus.pointee = .haveData
                return input
            }
            let count = min(Int(output.frameLength), expected)
            guard error == nil, status != .error, next == frames.upperBound,
                count >= max(1, expected - 32),
                let pcm = output.int16ChannelData?[0]
            else { return nil }
            return ConversationAudio.wav(pcm: pcm, count: count).base64EncodedString()
        }
    }

    // The tap and the detector queue only hold the lock while exchanging
    // immutable chunks. Conversion and event delivery never take it.
    private let lock = NSLock()
    private var sampleRate: Double = 0
    private var previousArrivalMs: Double?
    private var history: [Chunk] = []
    private var chunks: [Chunk] = []
    private var start: Int?
    private var earliestStart = 0
    private var closed = false

    func append(
        _ samples: UnsafePointer<Float>, count: Int, stride: Int, endingAt frame: UInt64,
        sampleRate rate: Double, atMs: Double
    ) {
        lock.lock()
        defer { lock.unlock() }
        guard !closed else { return }
        guard rate.isFinite, rate >= 8_000, rate <= 96_000, count > 0,
            count <= Int(rate * Self.historySeconds), stride > 0,
            let end = Int(exactly: frame), end >= count, atMs.isFinite,
            sampleRate == 0 || sampleRate == rate
        else {
            discardLocked()
            return
        }
        sampleRate = rate
        let first = end - count
        if let previous = history.last, previous.end != first {
            discardLocked()
        }
        if let previous = previousArrivalMs,
            atMs < previous || atMs - previous > 500 + Double(count) / rate * 1000
        {
            discardLocked()
        }
        previousArrivalMs = atMs

        let copied: [Float]
        if stride == 1 {
            copied = Array(UnsafeBufferPointer(start: samples, count: count))
        } else {
            copied = (0..<count).map { samples[$0 * stride] }
        }
        let chunk = Chunk(start: first, samples: copied)
        history.append(chunk)
        let oldest = end - Int(rate * Self.historySeconds)
        while let first = history.first, first.end <= oldest { history.removeFirst() }

        // Keep enough to decide a delayed end, then stop allocating for this
        // candidate. A clip crossing the limit is rejected in its entirety.
        if let start = start, first < start + Int(rate * Double(Self.maxSeconds)) {
            chunks.append(chunk)
        }
    }

    func begin(atAudioMs audioMs: Double) {
        lock.lock()
        defer { lock.unlock() }
        resetCandidateLocked()
        guard !closed, let voiced = frame(at: audioMs),
            let oldest = history.first, let latest = history.last
        else { return }
        let first = max(earliestStart, voiced - Int(sampleRate * Self.preRollMs / 1000))
        guard first >= oldest.start, first < voiced, voiced <= latest.end else { return }
        start = first
        chunks = history.filter { $0.end > first }
    }

    func finish(atAudioMs endMs: Double, lastVoiceAudioMs: Double?) -> Clip? {
        lock.lock()
        defer {
            if let boundary = frame(at: endMs) { earliestStart = max(earliestStart, boundary) }
            resetCandidateLocked()
            lock.unlock()
        }
        guard !closed, let start = start, let lastVoice = lastVoiceAudioMs,
            lastVoice <= endMs, let voiceEnd = frame(at: lastVoice), voiceEnd > start,
            let end = frame(at: min(endMs, lastVoice + Self.tailMs)),
            let last = chunks.last, end <= last.end,
            end - start <= Int(sampleRate * Double(Self.maxSeconds))
        else { return nil }
        return Clip(sampleRate: sampleRate, frames: start..<end, chunks: chunks)
    }

    func discardCandidate(throughAudioMs audioMs: Double) {
        lock.lock()
        if let boundary = frame(at: audioMs) { earliestStart = max(earliestStart, boundary) }
        resetCandidateLocked()
        lock.unlock()
    }

    func discontinuity() {
        lock.lock()
        discardLocked()
        lock.unlock()
    }

    func close() {
        lock.lock()
        closed = true
        discardLocked()
        lock.unlock()
    }

    private func frame(at audioMs: Double) -> Int? {
        guard audioMs.isFinite, audioMs >= 0, sampleRate > 0 else { return nil }
        return Int(exactly: (audioMs / 1000 * sampleRate).rounded())
    }

    private func resetCandidateLocked() {
        start = nil
        chunks = []
    }

    private func discardLocked() {
        resetCandidateLocked()
        if let latest = history.last { earliestStart = max(earliestStart, latest.end) }
        history = []
        previousArrivalMs = nil
    }

    /// 44-byte PCM WAV header followed immediately by the mono sample bytes.
    /// AVAudioFormat supplies native PCM16, which is little-endian on Apple platforms.
    private static func wav(pcm: UnsafePointer<Int16>, count: Int) -> Data {
        let byteCount = count * MemoryLayout<Int16>.size
        let rate = UInt32(outputRate)
        var data = Data(capacity: 44 + byteCount)
        func append<T: FixedWidthInteger>(_ value: T) {
            var little = value.littleEndian
            withUnsafeBytes(of: &little) { data.append(contentsOf: $0) }
        }
        data.append(contentsOf: "RIFF".utf8)
        append(UInt32(36 + byteCount))
        data.append(contentsOf: "WAVEfmt ".utf8)
        append(UInt32(16))
        append(UInt16(1)) // PCM
        append(UInt16(1)) // mono
        append(rate)
        append(rate * 2)
        append(UInt16(2))
        append(UInt16(16))
        data.append(contentsOf: "data".utf8)
        append(UInt32(byteCount))
        data.append(UnsafeRawPointer(pcm).assumingMemoryBound(to: UInt8.self), count: byteCount)
        return data
    }
}

/// A single opt-in hold, from its first microphone buffer through release.
/// A gap invalidates the whole clip. The tap only copies samples and seals
/// the range at release, leaving conversion to the command task.
final class DictationAudio {
    private let lock = NSLock()
    private let startedAt: TimeInterval
    private var sealed = false
    private var sampleRate: Double = 0
    private var frames = 0
    private var nextSampleTime: AVAudioFramePosition?
    private var lastArrival: TimeInterval?
    private var lastBufferDuration: TimeInterval = 0
    private var chunks: [ConversationAudio.Chunk] = []

    init(startedAt: TimeInterval = ProcessInfo.processInfo.systemUptime) {
        self.startedAt = startedAt
    }

    func append(
        _ buffer: AVAudioPCMBuffer, sampleTime: AVAudioFramePosition?,
        at arrival: TimeInterval = ProcessInfo.processInfo.systemUptime
    ) {
        lock.lock()
        defer { lock.unlock() }
        guard !sealed else { return }

        let rate = buffer.format.sampleRate
        let count = Int(buffer.frameLength)
        guard withinLimit(arrival), rate >= 8_000, rate <= 96_000,
            sampleRate == 0 || sampleRate == rate,
            count > 0, count <= Int(rate * Double(ConversationAudio.maxSeconds)) - frames,
            let sampleTime = sampleTime, nextSampleTime == nil || nextSampleTime == sampleTime,
            let samples = buffer.floatChannelData?[0]
        else {
            discardLocked()
            return
        }
        let (next, overflow) = sampleTime.addingReportingOverflow(AVAudioFramePosition(count))
        guard !overflow else {
            discardLocked()
            return
        }

        let stride = buffer.format.isInterleaved ? Int(buffer.format.channelCount) : 1
        let copied: [Float]
        if stride == 1 {
            copied = Array(UnsafeBufferPointer(start: samples, count: count))
        } else {
            copied = (0..<count).map { samples[$0 * stride] }
        }
        chunks.append(ConversationAudio.Chunk(start: frames, samples: copied))
        frames += count
        sampleRate = rate
        nextSampleTime = next
        lastArrival = arrival
        lastBufferDuration = Double(count) / rate
    }

    func seal(at release: TimeInterval = ProcessInfo.processInfo.systemUptime) {
        lock.lock()
        defer { lock.unlock() }
        guard !sealed else { return }
        // The last complete buffer normally arrives within one buffer period.
        // Allow tap delivery jitter, but reject a stalled microphone.
        guard withinLimit(release), let lastArrival = lastArrival,
            release >= lastArrival, release - lastArrival <= lastBufferDuration + 0.1
        else {
            discardLocked()
            return
        }
        sealed = true
    }

    func discard() {
        lock.lock()
        discardLocked()
        lock.unlock()
    }

    func takeClip() -> ConversationAudio.Clip? {
        lock.lock()
        defer { lock.unlock() }
        guard sealed, !chunks.isEmpty else { return nil }
        let clip = ConversationAudio.Clip(
            sampleRate: sampleRate, frames: 0..<frames, chunks: chunks)
        discardLocked()
        return clip
    }

    private func withinLimit(_ time: TimeInterval) -> Bool {
        let elapsed = time - startedAt
        return elapsed >= 0 && elapsed <= Double(ConversationAudio.maxSeconds)
    }

    private func discardLocked() {
        sealed = true
        chunks = []
    }
}
