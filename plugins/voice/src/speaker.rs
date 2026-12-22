// The relay's far end on a real phone (docs/33, M-voice-2).
//
// `tts::Player` is the contract and `tts::VirtualPlayer` is the same shape with
// the audio thrown away, which is how the scheduler was measured without a
// device. This is the other implementation: one `Voice::enqueue_speech` per
// sentence, over the bridge to the AVAudioPlayerNode on the engine AudioFront
// already holds. There is no `target_os` in this file — off iOS `Voice` rejects
// every one of these calls with a sentence (fallback.rs), which is exactly what
// a player that cannot play should answer.

use std::sync::{Arc, Mutex};
use std::time::Instant;

use async_trait::async_trait;
use tauri::{AppHandle, Runtime};

use crate::models::{SpeechEnqueued, SpeechPosition};
use crate::tts::{Heard, PlaybackState, Player, SentenceAudio, SentenceMarks, TtsError};
use crate::VoiceExt;

/// The reason `stop()` gives Swift. `Player::stop` has no reason of its own —
/// barge-in is the only thing that calls it — and the command's own default is
/// the same word.
const STOP_REASON: &str = "interrupted";

/// Where a `DevicePlayer`'s sentences go: Swift's player over the bridge (the
/// `AppHandle`, through `Voice`), or the Android voice process over its socket
/// (`Arc<EngineLink>`, engine_link.rs). The same three calls, the same answers.
#[async_trait]
pub trait SpeechOut: Send + Sync + 'static {
    #[allow(clippy::too_many_arguments)]
    async fn enqueue_speech(
        &self,
        utterance: u64,
        index: u32,
        chars: u32,
        last: bool,
        part: u32,
        complete: bool,
        marks: SentenceMarks,
        sample_rate: u32,
        pcm: Vec<u8>,
    ) -> crate::Result<SpeechEnqueued>;
    async fn finish_speech(&self, utterance: u64) -> crate::Result<()>;
    async fn stop_speaking(&self, reason: String) -> crate::Result<SpeechPosition>;
}

#[async_trait]
impl<R: Runtime> SpeechOut for AppHandle<R> {
    async fn enqueue_speech(
        &self,
        utterance: u64,
        index: u32,
        chars: u32,
        last: bool,
        part: u32,
        complete: bool,
        marks: SentenceMarks,
        sample_rate: u32,
        pcm: Vec<u8>,
    ) -> crate::Result<SpeechEnqueued> {
        self.voice()
            .enqueue_speech(utterance, index, chars, last, part, complete, marks, sample_rate, pcm)
            .await
    }

    async fn finish_speech(&self, utterance: u64) -> crate::Result<()> {
        self.voice().finish_speech(utterance).await
    }

    async fn stop_speaking(&self, reason: String) -> crate::Result<SpeechPosition> {
        self.voice().stop_speaking(reason).await
    }
}

pub struct DevicePlayer<O: SpeechOut> {
    app: O,
    /// One number per turn of conversation, increasing. Swift drops a sentence
    /// whose utterance is not the one it is playing, which is how audio the
    /// vendor finished after a barge-in is thrown away rather than spoken into
    /// the next turn.
    utterance: u64,
    book: Mutex<Book>,
}

#[derive(Default)]
struct Book {
    /// The margin the last enqueue answered with, and when it answered. Nothing
    /// polls the phone for it: every enqueue refreshes it and between enqueues
    /// it decays with the wall clock, which is what playback does anyway.
    queued_ahead_ms: f64,
    measured_at: Option<Instant>,
    /// Set while native playback is paused so wall-clock decay stops and the
    /// relay holds back further synthesis admission.
    paused_at: Option<Instant>,
    /// Where each sentence starts on the player's timeline and how long it is.
    /// Swift answers a stop with a sentence index and a position on that same
    /// timeline, and this is what turns the pair back into `Heard`.
    sentences: Vec<Placed>,
}

struct Placed {
    id: u64,
    start_ms: f64,
    duration_ms: f64,
}

impl<O: SpeechOut> DevicePlayer<O> {
    pub fn new(app: O, utterance: u64) -> Self {
        Self {
            app,
            utterance,
            book: Mutex::new(Book::default()),
        }
    }

    /// The turn this player speaks for.
    pub fn utterance(&self) -> u64 {
        self.utterance
    }
}

#[async_trait]
impl<O: SpeechOut> Player for DevicePlayer<O> {
    async fn enqueue(&self, sentence: SentenceAudio) -> Result<PlaybackState, TtsError> {
        let duration_ms = sentence.format.duration_ms(sentence.pcm.len());
        // The lock is taken only after the await: a std MutexGuard held across
        // one would make this future non-Send and the trait object impossible.
        let ack = self
            .app
            .enqueue_speech(
                self.utterance,
                sentence.id as u32,
                sentence.chars as u32,
                sentence.last,
                sentence.part,
                sentence.complete,
                sentence.marks,
                sentence.format.sample_rate_hz,
                sentence.pcm,
            )
            .await
            .map_err(|e| TtsError::Player(e.to_string()))?;

        if ack.dropped {
            // Swift compares utterances, not sentences, and a player carries one
            // utterance for its whole life — so a drop is always about the turn.
            // Which way round it is decides everything: this turn behind the one
            // being spoken is the turn being refused, and every sentence behind
            // this one would go the same way, so the relay winds the turn up
            // (tts/relay.rs). This turn ahead of it is the previous turn's tail
            // still running: the same sentence is taken as soon as that ends, and
            // `queued_ms` is how much of it is left. Neither is an empty queue —
            // that reads as "run further ahead".
            return Err(if ack.busy {
                TtsError::Busy {
                    tail_ms: ack.queued_ms,
                }
            } else {
                TtsError::Cancelled
            });
        }

        let mut book = self.book.lock().unwrap();
        book.queued_ahead_ms = ack.queued_ms;
        book.measured_at = Some(Instant::now());
        // A sentence arrives in pieces. Its row starts where the first piece
        // was placed and runs to the end of the latest one, which counts a gap
        // the player waited out inside the sentence as part of it — the same
        // timeline Swift's clock keeps.
        match book.sentences.iter_mut().find(|s| s.id == sentence.id) {
            Some(placed) => {
                placed.duration_ms = ack.start_ms + duration_ms - placed.start_ms;
            }
            None => book.sentences.push(Placed {
                id: sentence.id,
                start_ms: ack.start_ms,
                duration_ms,
            }),
        }
        Ok(PlaybackState {
            queued_ahead_ms: ack.queued_ms,
            playing: true,
        })
    }

    async fn state(&self) -> Result<PlaybackState, TtsError> {
        let book = self.book.lock().unwrap();
        if book.paused_at.is_some() {
            return Ok(PlaybackState {
                queued_ahead_ms: f64::INFINITY,
                playing: false,
            });
        }
        let Some(measured_at) = book.measured_at else {
            return Ok(PlaybackState {
                queued_ahead_ms: 0.0,
                playing: false,
            });
        };
        let since = measured_at.elapsed().as_secs_f64() * 1000.0;
        let queued_ahead_ms = (book.queued_ahead_ms - since).max(0.0);
        Ok(PlaybackState {
            queued_ahead_ms,
            playing: queued_ahead_ms > 0.0,
        })
    }

    fn set_paused(&self, paused: bool) {
        let mut book = self.book.lock().unwrap();
        if paused {
            if book.paused_at.is_none() {
                let now = Instant::now();
                if let Some(measured_at) = book.measured_at {
                    let since = now.saturating_duration_since(measured_at).as_secs_f64() * 1000.0;
                    book.queued_ahead_ms = (book.queued_ahead_ms - since).max(0.0);
                    book.measured_at = Some(now);
                }
                book.paused_at = Some(now);
            }
        } else if book.paused_at.take().is_some() && book.measured_at.is_some() {
            book.measured_at = Some(Instant::now());
        }
    }

    async fn finish(&self) -> Result<(), TtsError> {
        self.app
            .finish_speech(self.utterance)
            .await
            .map_err(|e| TtsError::Player(e.to_string()))
    }

    async fn stop(&self) -> Result<Heard, TtsError> {
        let at = self
            .app
            .stop_speaking(STOP_REASON.to_string())
            .await
            .map_err(|e| TtsError::Player(e.to_string()))?;

        let mut book = self.book.lock().unwrap();
        book.queued_ahead_ms = 0.0;
        book.measured_at = None;
        book.paused_at = None;
        // -1 is Swift saying nothing was playing. The same answer VirtualPlayer
        // gives for a queue that never started.
        if at.index < 0 {
            return Ok(Heard {
                sentence: 0,
                position_ms: 0.0,
                duration_ms: 0.0,
            });
        }
        let id = at.index as u64;
        // `playedMs` is on the player's timeline, which is the timeline every
        // `startMs` above came back on, so the difference is the position
        // inside that sentence. Swift's own linear character offset is not used
        // here and nothing else reads it either: a sentence and a position in it
        // is the grain an interruption is recorded at.
        let Some(placed) = book.sentences.iter().find(|s| s.id == id) else {
            return Ok(Heard {
                sentence: id,
                position_ms: 0.0,
                duration_ms: 0.0,
            });
        };
        Ok(Heard {
            sentence: id,
            position_ms: (at.played_ms - placed.start_ms).clamp(0.0, placed.duration_ms),
            duration_ms: placed.duration_ms,
        })
    }
}

/// Where a turn's audio goes, asked for one turn at a time.
///
/// A player carries the utterance number for its whole life — Swift drops a
/// sentence whose utterance is not the one it is playing, which is how audio the
/// vendor finished after a barge-in is thrown away instead of spoken into the
/// next turn — so a new turn cannot reuse the last turn's player. The session
/// (session.rs) asks for one here each time it opens a turn, and the trait is
/// what lets its tests run against a player with no phone underneath it.
pub trait Speakers: Send + Sync + 'static {
    fn player(&self, utterance: u64) -> Arc<dyn Player>;
}

/// The phone's own speaker.
pub struct DeviceSpeakers<O: SpeechOut + Clone> {
    app: O,
}

impl<O: SpeechOut + Clone> DeviceSpeakers<O> {
    pub fn new(app: O) -> Self {
        Self { app }
    }
}

impl<O: SpeechOut + Clone> Speakers for DeviceSpeakers<O> {
    fn player(&self, utterance: u64) -> Arc<dyn Player> {
        Arc::new(DevicePlayer::new(self.app.clone(), utterance))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tts::AudioFormat;
    use std::time::Duration;

    struct StubOut;

    #[async_trait]
    impl SpeechOut for StubOut {
        async fn enqueue_speech(
            &self,
            _utterance: u64,
            _index: u32,
            _chars: u32,
            _last: bool,
            _part: u32,
            _complete: bool,
            _marks: SentenceMarks,
            _sample_rate: u32,
            _pcm: Vec<u8>,
        ) -> crate::Result<SpeechEnqueued> {
            Ok(SpeechEnqueued {
                dropped: false,
                busy: false,
                queued_ms: 4000.0,
                start_ms: 0.0,
            })
        }

        async fn finish_speech(&self, _utterance: u64) -> crate::Result<()> {
            Ok(())
        }

        async fn stop_speaking(&self, _reason: String) -> crate::Result<SpeechPosition> {
            Ok(SpeechPosition {
                speaking: false,
                utterance: 1,
                index: -1,
                char_offset: 0,
                played_ms: 0.0,
            })
        }
    }

    #[tokio::test]
    async fn set_paused_freezes_decay_and_stops_admission_until_resumed() {
        let player = DevicePlayer::new(StubOut, 1);
        player
            .enqueue(SentenceAudio {
                id: 0,
                format: AudioFormat::PCM16_24K_MONO,
                pcm: vec![0; 4800],
                chars: 4,
                last: false,
                part: 0,
                complete: true,
                marks: SentenceMarks::default(),
            })
            .await
            .unwrap();

        tokio::time::sleep(Duration::from_millis(40)).await;
        player.set_paused(true);
        let frozen = player.book.lock().unwrap().queued_ahead_ms;
        assert!(frozen > 3000.0 && frozen < 4000.0, "frozen={frozen}");

        let paused_state = player.state().await.unwrap();
        assert!(paused_state.queued_ahead_ms.is_infinite());
        assert!(!paused_state.playing);

        tokio::time::sleep(Duration::from_millis(80)).await;
        player.set_paused(false);
        let resumed_state = player.state().await.unwrap();
        assert!(resumed_state.queued_ahead_ms.is_finite());
        assert!(resumed_state.playing);
        assert!(
            resumed_state.queued_ahead_ms > frozen - 40.0
                && resumed_state.queued_ahead_ms <= frozen,
            "resumed={} frozen={frozen}",
            resumed_state.queued_ahead_ms
        );

        player.set_paused(true);
        player.stop().await.unwrap();
        assert!(player.book.lock().unwrap().paused_at.is_none());
    }
}
