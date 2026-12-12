import AVFoundation
import Foundation
import XCTest
@testable import tauri_plugin_voice

final class DictationAudioTests: XCTestCase {
    func testWaveContainsTheWholeHoldAndStopsAtRelease() throws {
        let capture = DictationAudio(startedAt: 0)
        let first = try buffer(sample: 0.25)
        let second = try buffer(sample: -0.25)
        capture.append(first, sampleTime: 8_000, at: 0.1)
        capture.append(second, sampleTime: 12_800, at: 0.2)
        capture.seal(at: 0.21)
        capture.append(first, sampleTime: 17_600, at: 0.3)

        let encoded = try XCTUnwrap(capture.takeClip()?.wavBase64())
        let wav = try XCTUnwrap(Data(base64Encoded: encoded))
        XCTAssertEqual(String(decoding: wav[0..<4], as: UTF8.self), "RIFF")
        XCTAssertEqual(value(wav, at: 20, bytes: 2), 1)
        XCTAssertEqual(value(wav, at: 22, bytes: 2), 1)
        XCTAssertEqual(value(wav, at: 24, bytes: 4), 16_000)
        XCTAssertEqual(value(wav, at: 34, bytes: 2), 16)
        XCTAssertEqual(Double(wav.count - 44) / 32, 200, accuracy: 2)
        XCTAssertGreaterThan(sample(wav, atMs: 25), 0)
        XCTAssertLessThan(sample(wav, atMs: 175), 0)
        XCTAssertNil(capture.takeClip())
    }

    func testDropsIncompleteAndOversizedHolds() throws {
        let audio = try buffer(sample: 0.25)
        let empty = DictationAudio(startedAt: 0)
        empty.seal(at: 0.1)
        XCTAssertNil(empty.takeClip())

        let missingTimestamp = DictationAudio(startedAt: 0)
        missingTimestamp.append(audio, sampleTime: nil, at: 0.1)
        missingTimestamp.seal(at: 0.1)
        XCTAssertNil(missingTimestamp.takeClip())

        let gap = DictationAudio(startedAt: 0)
        gap.append(audio, sampleTime: 0, at: 0.1)
        gap.append(audio, sampleTime: 4_801, at: 0.2)
        gap.append(audio, sampleTime: 9_601, at: 0.3)
        gap.seal(at: 0.31)
        XCTAssertNil(gap.takeClip())

        let stalled = DictationAudio(startedAt: 0)
        stalled.append(audio, sampleTime: 0, at: 0.1)
        stalled.seal(at: 0.4)
        XCTAssertNil(stalled.takeClip())

        let cancelled = DictationAudio(startedAt: 0)
        cancelled.append(audio, sampleTime: 0, at: 0.1)
        cancelled.seal(at: 0.1)
        cancelled.discard()
        XCTAssertNil(cancelled.takeClip())

        let tooLong = DictationAudio(startedAt: 0)
        for index in 0..<300 {
            tooLong.append(audio, sampleTime: Int64(index * 4_800), at: Double(index + 1) / 10)
        }
        tooLong.seal(at: 30.001)
        XCTAssertNil(tooLong.takeClip())

        let tooManyFrames = DictationAudio(startedAt: 0)
        for index in 0...300 {
            tooManyFrames.append(
                audio, sampleTime: Int64(index * 4_800), at: Double(index + 1) / 20)
        }
        tooManyFrames.seal(at: 15.1)
        XCTAssertNil(tooManyFrames.takeClip())
    }

    func testOptionalCommandFields() throws {
        let decoder = JSONDecoder()
        let defaultArgs = try decoder.decode(StartDictationArgs.self, from: Data("{}".utf8))
        XCTAssertNil(defaultArgs.captureAudio)
        let enabled = try decoder.decode(
            StartDictationArgs.self, from: Data(#"{"captureAudio":true}"#.utf8))
        XCTAssertEqual(enabled.captureAudio, true)

        let encoder = JSONEncoder()
        let text = try encoder.encode(StopDictationReply(transcript: "hi", audioWavBase64: nil))
        let textReply = try JSONSerialization.jsonObject(with: text) as? [String: String]
        XCTAssertEqual(textReply, ["transcript": "hi"])
        let audio = try encoder.encode(StopDictationReply(transcript: "hi", audioWavBase64: "aGk="))
        let audioReply = try JSONSerialization.jsonObject(with: audio) as? [String: String]
        XCTAssertEqual(audioReply, ["transcript": "hi", "audioWavBase64": "aGk="])
    }

    private func buffer(sample: Float) throws -> AVAudioPCMBuffer {
        let format = try XCTUnwrap(AVAudioFormat(
            commonFormat: .pcmFormatFloat32, sampleRate: 48_000, channels: 1, interleaved: false))
        let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4_800))
        buffer.frameLength = 4_800
        let samples = try XCTUnwrap(buffer.floatChannelData?[0])
        samples.initialize(repeating: sample, count: 4_800)
        return buffer
    }

    private func value(_ data: Data, at offset: Int, bytes: Int) -> Int {
        (0..<bytes).reduce(0) { $0 | (Int(data[offset + $1]) << ($1 * 8)) }
    }

    private func sample(_ data: Data, atMs offset: Int) -> Int16 {
        Int16(bitPattern: UInt16(value(data, at: 44 + offset * 32, bytes: 2)))
    }
}
