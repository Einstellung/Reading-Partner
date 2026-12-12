import Foundation
import XCTest
@testable import tauri_plugin_voice

final class ConversationAudioTests: XCTestCase {
    func testWaveContainsOnlyItsTurnAtDifferentInputRate() throws {
        let capture = ConversationAudio()
        append(capture, endsAtMs: 100, sample: 0.25)
        append(capture, endsAtMs: 200, sample: 0.25)
        append(capture, endsAtMs: 300, sample: 0.25)
        capture.begin(atAudioMs: 300)
        append(capture, endsAtMs: 400, sample: 0.25)
        append(capture, endsAtMs: 500, sample: 0.25)
        append(capture, endsAtMs: 600, sample: -0.25)
        let first = try wav(capture.finish(atAudioMs: 500, lastVoiceAudioMs: 400))
        XCTAssertEqual(String(decoding: first[0..<4], as: UTF8.self), "RIFF")
        XCTAssertEqual(String(decoding: first[8..<16], as: UTF8.self), "WAVEfmt ")
        XCTAssertEqual(value(first, at: 20, bytes: 2), 1)
        XCTAssertEqual(value(first, at: 22, bytes: 2), 1)
        XCTAssertEqual(value(first, at: 24, bytes: 4), 16_000)
        XCTAssertEqual(value(first, at: 34, bytes: 2), 16)
        XCTAssertEqual(String(decoding: first[36..<40], as: UTF8.self), "data")
        XCTAssertEqual(value(first, at: 40, bytes: 4), first.count - 44)
        XCTAssertEqual(value(first, at: 4, bytes: 4), first.count - 8)
        // Start is 50 ms (duck minus pre-roll), end is 496 ms (last voice plus tail).
        XCTAssertEqual(Double(first.count - 44) / 32, 446, accuracy: 2)
        XCTAssertGreaterThan(sample(first, afterMs: 8), 0)
        XCTAssertGreaterThan(sample(first, afterMs: 432), 0)

        append(capture, endsAtMs: 700, sample: -0.25)
        capture.begin(atAudioMs: 700)
        append(capture, endsAtMs: 800, sample: -0.25)
        let second = try wav(capture.finish(atAudioMs: 800, lastVoiceAudioMs: 750))
        // A new turn's pre-roll is clipped to the preceding endpoint (500 ms).
        XCTAssertEqual(Double(second.count - 44) / 32, 300, accuracy: 2)
        XCTAssertLessThan(sample(second, afterMs: 8), 0)
    }

    func testDiscardsDeniedMissingCancelledAndOversizedAudio() {
        let capture = ConversationAudio()
        for end in [100, 200, 300] { append(capture, endsAtMs: end, sample: 0.25) }
        capture.begin(atAudioMs: 300)
        capture.discardCandidate(throughAudioMs: 300)
        XCTAssertNil(capture.finish(atAudioMs: 300, lastVoiceAudioMs: 290))

        append(capture, endsAtMs: 400, sample: 0.25)
        capture.begin(atAudioMs: 400)
        capture.discontinuity()
        append(capture, endsAtMs: 500, sample: 0.25)
        XCTAssertNil(capture.finish(atAudioMs: 500, lastVoiceAudioMs: 490))

        append(capture, endsAtMs: 600, sample: 0.25)
        capture.begin(atAudioMs: 600)
        XCTAssertNil(capture.finish(atAudioMs: 600, lastVoiceAudioMs: nil))

        append(capture, endsAtMs: 700, sample: 0.25)
        capture.begin(atAudioMs: 700)
        for end in stride(from: 800, through: 30_800, by: 100) {
            append(capture, endsAtMs: end, sample: 0.25)
        }
        XCTAssertNil(capture.finish(atAudioMs: 30_800, lastVoiceAudioMs: 30_750))

        append(capture, endsAtMs: 30_900, sample: 0.25)
        capture.begin(atAudioMs: 30_900)
        capture.close()
        append(capture, endsAtMs: 31_000, sample: 0.25)
        capture.begin(atAudioMs: 31_000)
        XCTAssertNil(capture.finish(atAudioMs: 31_000, lastVoiceAudioMs: 30_900))
    }

    func testOptionalArgumentAndWireField() throws {
        let empty = try JSONDecoder().decode(StartConversationArgs.self, from: Data("{}".utf8))
        XCTAssertNil(empty.captureAudio)
        let enabled = try JSONDecoder().decode(
            StartConversationArgs.self, from: Data(#"{"captureAudio":true}"#.utf8))
        XCTAssertEqual(enabled.captureAudio, true)
        var event = ConversationEvent(kind: "speech-end", turn: 1, text: "hi")
        var payload = try JSONSerialization.jsonObject(with: JSONEncoder().encode(event)) as? [String: Any]
        XCTAssertNil(payload?["audioWavBase64"])
        event.audioWavBase64 = "aGk="
        payload = try JSONSerialization.jsonObject(with: JSONEncoder().encode(event)) as? [String: Any]
        XCTAssertEqual(payload?["audioWavBase64"] as? String, "aGk=")
        XCTAssertEqual(payload?["text"] as? String, "hi")
    }

    private func append(_ capture: ConversationAudio, endsAtMs: Int, sample: Float) {
        let frameCount = 4800
        let samples = [Float](repeating: sample, count: frameCount)
        samples.withUnsafeBufferPointer { samples in
            capture.append(
                samples.baseAddress!, count: frameCount, stride: 1,
                endingAt: UInt64(endsAtMs * 48), sampleRate: 48_000, atMs: Double(endsAtMs))
        }
    }

    private func wav(_ clip: ConversationAudio.Clip?) throws -> Data {
        let base64 = try XCTUnwrap(clip?.wavBase64())
        return try XCTUnwrap(Data(base64Encoded: base64))
    }

    private func value(_ data: Data, at offset: Int, bytes: Int) -> Int {
        (0..<bytes).reduce(0) { $0 | (Int(data[offset + $1]) << ($1 * 8)) }
    }

    private func sample(_ data: Data, afterMs: Int) -> Int16 {
        Int16(bitPattern: UInt16(value(data, at: 44 + afterMs * 32, bytes: 2)))
    }
}
