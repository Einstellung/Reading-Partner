# tauri-plugin-voice

The native half of hold-to-talk dictation (`docs/companion/15-语音输入.md`) and of the
full-duplex call (`docs/info/33-语音简报.md`, where the probe this grew out of also
lives). iOS only: `ios/Sources` captures the
microphone through `AVAudioEngine` with the voice-processing (echo cancelling)
unit on, and transcribes it on device with `SpeechAnalyzer` +
`SpeechTranscriber`. Nothing leaves the phone and there is no key to configure.
Rust is the bridge; everywhere that is not iOS the plugin registers and rejects
the start with a sentence.

Commands, all invoked as `plugin:voice|<name>`:

| command | arguments | answer |
|---|---|---|
| `start_dictation` | optional `locale`, optional `contextualStrings` | — |
| `stop_dictation` | — | `{ transcript }` |
| `cancel_dictation` | — | — |
| `release_microphone` | — | — |

Both `start_dictation` arguments can be absent rather than null: the invoke
payload is `JSON.stringify`d and undefined properties vanish, so a book with no
glossary and no language chosen sends `{}`.

The composer normally does pass a locale, from `settings.dictationLocale`.
Without one the native side walks `Locale.preferredLanguages` and takes the
first in `SpeechTranscriber.supportedLocales`, falling back to `en-US` —
a fallback for the window before settings load, not a mode to rely on. Following
the device is what transcribes Chinese speech as confident English
(docs/pitfall/164), because cross-language decoding is total rather than
degraded. `Locale.current` is not usable for any of this (docs/33).

One event, subscribed with `addPluginListener('voice', 'dictation', cb)`:

| payload | when |
|---|---|
| `{ kind: "volatile", text }` | the un-finalized tail was re-guessed; it replaces the last volatile, and covers only what is beyond the last final |
| `{ kind: "final", text }` | a stretch settled and is appended; it also clears the tail, empty text included |
| `{ kind: "level", value }` | input level 0..1 for the meter, about 10 Hz |
| `{ kind: "timing", timing }` | the hold is down; where each step of the press went, in milliseconds. Numbers and states only, never words |

Those four `kind` values are the whole vocabulary. The webview's reducer has no
default branch, so a fifth kind leaves it holding `undefined` and the next
event throws inside a callback nothing catches — a hot microphone with a dead
handler. `text` is always present and always a string, `""` included.

Errors have one channel: rejecting a command. Tauri rejects with a plain string
and the composer renders it raw under the bar, so every rejection here is a
user-facing English sentence. A hold that recorded no speech is **not** an
error — `stop_dictation` resolves `{ transcript: "" }` and the webview shows its
own line for it.

Lifecycle the native side honours, because the webview depends on all of it:

- Nothing is emitted before `start_dictation`'s response reaches the webview.
  The hold sits in `arming` until then and drops every event that arrives first.
- Nothing is emitted after `stop_dictation` is received. The listener stays
  registered through the flush, and on a flush timeout the webview permits a new
  hold while the old one is still subscribed, so a late event would land twice
  in the next hold's transcript. The accumulator keeps working; only the
  emission stops.
- `stop_dictation` returns the whole transcript, not the flushed tail. The
  webview uses it as a replacement for the streamed text, not a supplement.
  Stretches are joined with the same CJK-aware seam rule as the webview's own
  fold, since the returned string does not pass through it.
- `cancel_dictation` is safe on a session that never produced a sample, and on
  no session at all.
- `release_microphone` resolves whatever it finds, including nothing, and is
  what ends a voice mode. See below: without it the microphone stays open.
  With a call live it ends the hold only and leaves the call, its voice and
  the stack alone: a call is ended by `stop_conversation` and nothing else
  (docs/pitfall/1019).
- A run tears down from `stop_dictation` alone: unmounting during the flush
  sends no cancel.
- `start_dictation` may arrive while a previous `stop_dictation` is still
  flushing. Every command runs on one serial chain, so the new start waits out
  the old teardown rather than fighting it for the audio session.

`AVAudioEngine.start()` can return without an error and leave the engine
stopped, with the tap never called once (docs/pitfall/132), and a tap whose
format disagrees with its node is silently never called either. Both are
checked, and either one fails the start with the disagreeing numbers in the
message.

A run ends for good when the audio session is interrupted. iOS refuses to
restart recording from the background (`!rec`, docs/33), so an interruption
tears the capture down and keeps the transcript, and the following
`stop_dictation` still answers with what was said. A five-minute backstop does
the same for a hold nobody released — the webview has no duration cap at all.

The microphone's lifetime is one voice mode, not one hold. The first
`start_dictation` builds the session, the voice-processing unit, the engine and
the tap; `stop_dictation` pauses the engine rather than stopping it, and the
next `start_dictation` inherits all four. Press to first audio buffer is 1082 ms
when the stack is rebuilt every time and 304 ms when it is inherited (28 holds,
iPhone 16 / iOS 26.6), and the head of a short sentence survives 9/9 rather than
2/13. `pause()` and not `stop()` because Apple documents `stop()` as releasing
what `prepare()` allocated.

The caller owes it one thing in return. The orange microphone indicator lights
at `engine.start()` (docs/pitfall/167), so it stays lit for as long as the stack
is kept, and `release_microphone` is the only thing that puts it out. Send it the
moment voice mode ends. Nothing here releases the stack for idleness — a hold
after a long pause is exactly the one worth keeping fast.

iOS takes the microphone back on its own, and the plugin watches for three ways
it does: an interruption beginning, an input route that went empty, and the app
leaving the screen — which is the only notice a locked screen gives, since it
posts no interruption at all (docs/pitfall/162). Between holds, any of them tears
the stack down and the next hold rebuilds it. During a hold they only refuse the
keep; the run tears itself down as it always did. Either way a hold never fails
for it, and `timing.reused` says which one happened with `timing.reuseSkipped`
beside it saying why.

## Speaking

The other half, and the newer one: `src/tts` turns a sentence into 24 kHz /
16-bit / mono PCM. The one voice is on-device Kokoro, on iOS only (see
"On-device Kokoro" below). Desktop and Android read nothing aloud: they have no
player (`fallback.rs`) and the plugin's ACL is granted on iOS alone. Xiaomi
MiMo, the network vendor desktop builds were wired to, was removed on
2026-10-18 together with its Settings key.

It is here rather than in the app crate because this plugin owns the audio: the
PCM is headed for an `AVAudioPlayerNode` on the same voice-processing engine
`AudioFront` already holds, and producer and consumer in one crate is a function
call instead of a cross-crate contract and a second ACL namespace. Nothing in it
is iOS-only: it compiles and runs on the Linux desktop, where the relay, the
trim and Kokoro itself (`--features kokoro`) are tested.

```
TtsBackend        one voice. KokoroBackend on the device (tts/kokoro.rs) is
                  the only implementation outside tests.
SilenceTrimmer    streaming head and tail trim, pushed bytes in, playable bytes
                  out.
SpeechRelay       sentences in, trimmed audio to the player in order, working
                  far enough ahead that playback never runs dry.
Player            where finished audio goes. DevicePlayer is the phone;
                  VirtualPlayer keeps the clock and throws the audio away, which
                  is how the relay is measured.
OpeningCache      one slot for the sentence that is known before it is asked
                  for.
CueStore          the program's own short lines ("我去想想。"), made when a call
                  opens and replayed from memory (tts/cues.rs).
```

The Swift half below is what consumes it. `Player` is the Rust-side shape of
that hand-off, `DevicePlayer` (`src/speaker.rs`) is the implementation that
calls `Voice::enqueue_speech` and `stop_speaking`, and `VirtualPlayer` is the
same shape with the audio thrown away, which is how the relay was measured
without a phone. Off iOS `Voice` rejects both, so `DevicePlayer` compiles
everywhere and speaks only where there is something to speak through.

### What the Swift half has to do

`Player` is the whole contract, and it has four calls.

`enqueue(piece)` takes one piece of a sentence — `id`, `chars`, `part` (from 0),
whether it is the `complete` piece that ends the sentence, whether that sentence
is the turn's `last`, the audio format, the sentence's timing marks, and PCM that
is already trimmed. Only the `complete` piece carries the pause that goes after
the sentence, and only it can carry `last`. `last` is there because a player
cannot work it out: a turn that ended and a turn that starved both look like a
queue running dry. It schedules a buffer on the player node and returns immediately, and
it answers with **how much audio is queued ahead of the playhead**, in
milliseconds, counting the one just added. That number is the only feedback the
relay gets and the only thing it needs: it is what says whether there is time to
synthesise another sentence or whether the speaker is about to run out. It is
not a sentence count, because sentences run from three characters to forty and a
count says nothing about how long the player can keep going.

`state()` is the same answer for the stretch where no sentence is being handed
over, and there is no command behind it: Rust keeps the last margin it was given
and subtracts the wall clock, which is what playback does anyway. Asking the
phone would be a round trip for a number that is already known.

`finish()` says the turn has no more sentences. It queues nothing and stops
nothing — what is queued plays to the end and the player falls silent on its own.
It is `last` for a turn that has no last sentence to put it on, and the relay
sends it only then: the flag on the audio is the one to prefer, because it
arrives with the sentence rather than a round trip behind it.

`stop()` drops every scheduled buffer that has not been heard and answers with
where the user was interrupted: the sentence id, how far into it the playhead
was, and that sentence's whole length. The caller turns the pair into a
character offset — `chars` came in with the audio for exactly that — which is how
the assistant's message gets truncated to what was actually heard (docs/33,
docs/27). `playerTime` on the node is the authority for that position; Rust's
side of the queue models it well enough to schedule against, never well enough
to truncate a transcript with.

Rust does not poll. Every enqueue refreshes the margin, and between enqueues it
decays with the wall clock, which is what playback does anyway.

The sentence at the head of the line is handed over in pieces as the vendor
streams it, so it starts playing from its first frames rather than after its
last. A piece goes once it holds `min_chunk_ms` (200 ms) of trimmed audio; the
trim releases everything up to the last loud window and holds back only the
quiet run after it, which is either a pause inside the sentence or the tail, and
the end of the stream says which. Sentences behind the head collect their audio
and go over when they reach the front. A piece refused as `busy` is put back and
offered again. A sentence that fails after some of it was handed over is closed
with a `complete` piece of silence, so the player is never left holding an open
sentence.

Running dry inside an open sentence (some pieces queued, the `complete` one not
yet) is the vendor being slower than the playhead, not the turn ending: Swift
does not stop. It schedules the next piece at an explicit `AVAudioTime` far
enough ahead of the render that it cannot land in the past, counts the gap into
`SpeechClock` so positions stay right, and logs `RP-TTS dry` and
`RP-TTS resumed` with how long the listener heard nothing. `RP-TTS first`
carries the marks (`requestedMs`, `firstAudioMs`, `handedMs`, all on
`CLOCK_MONOTONIC_RAW`) beside the moment the first frame was scheduled, and
`RP-TTS played` the moment the `complete` piece finished.

Audio made ahead of need goes in with `SpeechRelay::push_audio(pcm, chars)`:
already trimmed, already carrying its pause, whole. It takes its place in line
like any sentence and never reaches the vendor. The cues use it: `prime_speech_cues`
makes a language's lines (`zh`, `en`) when a call opens, and `speak_cue` opens a
turn, pushes the stored audio, and closes it, cutting off whatever was speaking
the way `speak_begin` does. A cue that was never made, or was made for a
different vendor, model, voice or text, is synthesised from its text instead.

| cue | text |
|---|---|
| `zh/think` | 我去想想。 |
| `zh/look` | 我查一下，你接着说。 |
| `zh/moment` | 稍等，我想一想。 |
| `en/think` | Let me think about that. |
| `en/look` | Let me look into that. |
| `en/moment` | Give me a moment, keep going. |

### When a turn is over

A turn's relay ends itself. `close` says no more sentences are coming; the loop
goes on synthesising what was already pushed and returns once the last of it has
reached the player, with `Drained` as its final event. Dropping the handle says
the same thing, and is finished the same way — what is queued and in flight is
still spoken, and the player is still told which sentence was the last. `stop`
is the other ending: barge-in, which cancels what is in flight, drops what is
queued and stops the player. Nothing idles between turns.

`Drained` is not the voice falling silent. It is every sentence handed over, and
what was handed over is still playing. Rust has no signal for the end of the
audio and does not offer one: the player node is what knows, and Swift says so
in the `speech` event's `speaking: 0`, with the `reason` telling a turn that
ended from one that starved. Anything waiting for a turn to be heard waits on
that event.

Which means `reason` has to be right whatever the turn did, and the flag it is
made of rides on the audio: `last` marks the final sentence, and a turn whose
final sentence never came back from the vendor has no audio left to mark. The
relay says it separately then, with `finish_speech`, before the loop ends. So
`done` is a turn that said everything it had, however many sentences it lost on
the way, and `underrun` is a queue that ran out while the turn was still open.
A consumer waiting for a turn to be over waits for `speaking: 0` and reads
`reason` to know which happened; it never waits for `done` alone.

A player refuses an `enqueue` about the turn and never about the sentence —
Swift compares utterances, and a player carries one for its whole life — but the
two directions mean opposite things. This turn behind the one being played is
over: it will never be spoken, so the relay winds it up instead of sending the
rest of the turn to be dropped a sentence at a time and paying the vendor for
each one. This turn ahead of it is only early: the player is finishing the
previous turn's tail, and the ack says how much of it is left. The relay holds
the sentence and offers it again until that tail runs out, so nothing is lost
and the turn starts late instead. It gives up only if the player goes on
refusing past the tail it reported.

The player outlives the relay, and the session keeps hold of it. A turn that
said everything it had to say still has audio in the air, and that audio has to
be stopped before the next turn speaks: opening a turn over a tail nobody
stopped is what the waiting above is for, and a turn that has to wait one out
starts as late as the tail is long. `speak_stop` on such a turn answers with an
error rather than a position when the player will not stop — the audio is still
going, and a position would read as a turn that had been silenced.

The same engine also speaks (`docs/33`, M-voice-2). An `AVAudioPlayerNode` is
attached to the stack the microphone already keeps and connected to the main
mixer at 24 kHz mono float32; pieces are queued onto it in order and play end
to end, with a gap inserted only where the queue ran dry inside an open sentence.

| command | arguments | answer |
|---|---|---|
| `stop_speaking` | optional `reason` | `{ speaking, utterance, index, charOffset, playedMs }` |
| `speech_probe` | `args` object, debug builds only | — (or the interruption leg's positions) |
| `speech_live` | `args` object, debug builds only | the relay's timeline for that turn |
| `speech_report` | — | the last bench run's measurements |

`speech_probe` also carries the turn probe, under the `mode` names `turn-start`,
`turn-stage`, `turn-finalize` and `turn-stop` (docs/33, M-voice-3). One pass is
one microphone, one `SpeechAnalyzer` with a `SpeechDetector` in its module list,
and every event on one clock: a record per tap buffer with the raw linear RMS on
it, every detector result, every transcript result, the stage names the harness
supplies and every forced `finalize(through: nil)` with what the volatile tail
was at the moment of the call. `turn-stop` answers with the whole of it.
Debug builds only, and it measures without deciding: no threshold, no turn
detector, no barge-in. `src/smoke/turn-probe.ts` drives it.

`speech_probe` plays sentences synthesised days ago and measures the player;
`speech_live` is the same twelve sentences through the session's voice, the
trim and the relay, which is the only path that runs every stage at once. It
needs the on-device voice downloaded, resolves when the last sentence has been
queued rather than when the voice stops, and is a debug build's tool.

`enqueue_speech` is deliberately **not** a command, and neither is
`finish_speech` beside it. Sentences are put on the queue from Rust, through
`Voice::enqueue_speech`, because the synthesiser lives there: making it a command
would carry the PCM into the webview and straight back out. Its shape is the
contract between the two halves:

| Rust sends | |
|---|---|
| `utterance` | one number per turn of conversation, increasing |
| `index` | sentence number within the turn, from 0 |
| `chars` | how many characters that sentence is. Never the text — nothing native has ever held a word anybody said, and this does not start |
| `last` | this is the turn's final sentence, on its `complete` piece only. `finish_speech`, carrying only the turn's `utterance`, says the same thing when the final sentence never came back to carry it |
| `part` | which piece of the sentence this is, from 0 |
| `complete` | this piece ends the sentence and carries the pause after it |
| `requestedMs`, `firstAudioMs`, `handedMs` | when the vendor was asked, when its first bytes came back, and when this piece left the relay, in `CLOCK_MONOTONIC_RAW` milliseconds. Diagnostics only |
| `sampleRate` | 24000. Anything else is refused with both numbers, never resampled |
| `pcm` | base64 of little-endian 16-bit mono, already trimmed; the `complete` piece also carries the pause after the sentence |

| Swift answers | |
|---|---|
| `dropped` | not the turn being played, so it was not queued |
| `busy` | which way round that was: true when the player is finishing an earlier turn and this sentence is early, false when the turn is behind what is playing and is over |
| `queuedMs` | speech now ahead of the listener — the whole queue minus what has been played, not the running total |
| `startMs` | where this sentence starts on the player's timeline |

The envelope is computed where the PCM already is. `enqueue` converts every
sample from 16-bit to float anyway, so squaring it on the way past costs one
multiply-add a frame and the whole sentence leaves as one event — against the
ten a second a second tap on the player would push, for a signal the webview
only replays against its own clock. It is the same dB-to-0..1 mapping the output
bus's meter uses, so the two are one signal at two rates. A delay and not a
timestamp: `startsInMs` counts from the player's own position with the output
latency already taken off, which is what lets the webview stamp the event on
arrival and never reconcile the two clocks. It is emitted only during a call —
`setConversation` is what installs the callback — and a barge-in makes every
sentence already sent unhearable, which the webview handles from `speech-stop`.

Queueing, timekeeping and interruption are Swift's. Trimming is not: the
threshold is a property of the vendor's audio — the lead-out is room tone at
-45..-65 dBFS, not silence (docs/pitfall/191) — so it belongs beside the vendor,
in `src/tts`, where it is measurable on a desktop and covered by tests. Swift
receives PCM that is already trimmed and already carries the pause that follows
the sentence, and answers with where it put it. Changing vendor changes
nothing on this side unless the new one speaks at some rate other than 24 kHz.

One more event, subscribed with `addPluginListener('voice', 'speech', cb)`:

| payload | when |
|---|---|
| `{ kind: "level", value }` | output level 0..1 for the orb, about 10 Hz, and one final `0` as the voice stops |
| `{ kind: "speaking", value, reason }` | `1` when a turn starts; `0` when it ends, with `done`, `underrun`, `interrupted`, `released` or `lost` |

A separate event name rather than a fifth `dictation` kind. The dictation
reducer has no default branch and every promise above about that event stays
exactly as it was: playback emits nothing on it, `DictationRun` is untouched,
and a composer subscribed to `dictation` cannot hear the voice at all.

What the playback path promises:

- A drained queue is a `stop()`. `scheduleBuffer` with no `when` splices buffers
  end to end, so a running frame total is the position in the speech — but the
  player's timeline keeps advancing through the trailing silence and through a
  gap where the next sentence has not arrived. Stopping on drain is what keeps
  the position honest; it covers a turn ending and a turn starving with the same
  mechanism, and only the `reason` tells them apart.
- `stop_speaking` reads the position before it stops the player, because
  stopping resets the timeline the position is measured on. `index` is the
  sentence the voice was cut in, which is the grain an interruption is recorded
  at: the model's text is kept whole and that sentence is flagged. `charOffset`
  is linear within the sentence and nothing reads it.
- Nothing resumes after an interruption. A route that went away, a session that
  was interrupted or an app that left the screen ends the turn with
  `reason: "lost"`, and what comes next is a new turn.
- **Speaking lights the orange indicator too.** It is the same engine, so the
  cost of one form is the cost of both: whoever opens a mouth owes a
  `release_microphone`. That command now stops the voice as well — an engine
  about to be torn down cannot go on speaking through — except under a live
  call, where it tears nothing down.
- A dictation hold that wants no player is served by a stack that has one, so
  speaking first and then holding to talk costs no rebuild. Holding first and
  then speaking costs one, and it is recorded in `timing.reuseSkipped`.
- The end of a hold will not park the engine while a sentence is still being
  spoken; the voice's own release parks it when the turn is over.

## The call

The full-duplex half (`docs/33`, M-voice-3; `ConversationRun.swift`): the
microphone stays open while the companion speaks, and who is talking is decided
on the phone. The webview's side of the contract is
`src/soul/voice/conversation.ts`; what follows is the native side of it.

| command | arguments | answer |
|---|---|---|
| `start_conversation` | optional `locale`, optional `contextualStrings` | — |
| `stop_conversation` | — | — |
| `set_speech_volume` | `value` 0..1 | — |

`start_conversation` takes the hold's two arguments with the hold's absence
rules, and refuses while a hold is live; `start_dictation` refuses while a call
is live. A call started over a call replaces it. There is no backstop: the
microphone stays open until `stop_conversation`, or until iOS takes it — an
interruption, an input route that went empty, the app leaving the screen (v1 is
foreground-only) — and every one of those ends with `state { running: false }`
so the webview is told rather than left listening. `stop_conversation` keeps the
stack parked the way a hold does, so `release_microphone` still owes the
indicator its release, and it returns as soon as the microphone is let go of —
the recogniser is finished off the chain, so a reply still playing goes on being
fed while the analyzer settles. The native side does not stop the player on any
ending: the webview does, through `speak_stop`, the moment it hears the state
event (voice-call.ts). What the native side takes away is the detector, and any
duck it was holding goes with it, so the player is at full volume for whatever
it says between the two.

A hold that arrives while a call is on its way down — an interruption's stop is
not on the command chain — waits for that stop to have released the microphone
before it opens its own, rather than building a stack the stop is about to tear
down. A hold that arrives while a call is live is refused.

One event, subscribed with `addPluginListener('voice', 'conversation', cb)`.
Every payload carries `turn`, the user turn it belongs to: the last one taken,
counted from 1 and bumped the moment the user has the floor; `0` before any was,
which is the turn the driver asks its own opening line as (voice-call.ts,
`KICKOFF_TURN`). `speech-end` and `final` never carry `0` — both belong to a
turn a `speech-stop` has taken.

| payload | when |
|---|---|
| `{ kind: "state", turn, running, reason }` | the call came up (`opened`) or went away (`closed`, `released`, `interrupted`, `lost`, `failed`) |
| `{ kind: "level", turn, value }` | input level 0..1, about 10 Hz |
| `{ kind: "speech-duck", turn }` | someone crossed the line; the player is already at the duck volume |
| `{ kind: "speech-stop", turn, cut? }` | it is the user; the player is already stopped, and `cut` is where — `{ utterance, sentence, charOffset, playedMs }`, read on the same queue turn as the stop. Absent when nothing was playing |
| `{ kind: "speech-resume", turn }` | a false alarm; the volume is already back |
| `{ kind: "speech-end", turn, text, silentMs }` | the user's turn is over: the recogniser's text for it, forced to settle with `finalize(through: nil)` first. `""` is still a turn |
| `{ kind: "final", turn, text, range }` | a stretch that settled after its turn was already sent, with `{ startMs, endMs }` on the call's audio timeline |
| `{ kind: "spoken", turn, utterance, reason }` | a turn's playback ended — the `speech` event's `speaking: 0`, carried here so one stream is the whole call |
| `{ kind: "envelope", turn, utterance, sentence, startsInMs, windowMs, values }` | one sentence was queued, with the shape it will be heard in: `values` is 0..1 an RMS window at a time, `windowMs` is 25, and `startsInMs` is how long after this event its first sample is heard. For the companion's mouth (docs/45); nothing in the call's own state reads it |

The four barge-in kinds are `VoiceTurn.swift`'s verdicts, and that file is a
line-for-line port of `src/soul/voice/turn-detect.ts`, defaults included.
The machine lives in `SpeechOut`, on the player's own serial queue: the tap
computes one dB number per buffer on the audio thread and dispatches it with its
timestamp, and the step, the act on the player (volume down, `stop()` with the
position read first, volume back) and the callback that emits the event all run
on that queue in one turn. No lock and no atomics on the audio thread beyond the
dispatch itself, and nothing can play between the verdict and the cut. The
immunity window is opened and closed by the player (`speaking: 1` / `0`), which
is why the detector sits beside it. The tap is not the machine's only driver: a
timer on the same queue steps it with silence every 250 ms once no buffer has
arrived for 500 ms, so a duck resumes and a turn ends on schedule when the tap
stops delivering (docs/pitfall/162 is the one way that has been seen; the
machine is written to be driven by time, `stepTurnDetect`'s own note).

`set_speech_volume` names the two levels rather than driving the volume: the
native side ducks to 0.25 and restores to 1 at the verdict, a round trip ahead
of the webview, and the command writes whichever level the call is in at the
moment it arrives — the webview sends its duck value on `speech-duck` and its
full value on `speech-resume`, so the two train themselves. It is the one
command here not on the serial chain, so nothing can hold a duck's value back
past the resume. A turn that starts inside a duck starts at the duck level and
comes up when the duck resolves.

A barge-in cuts the player, and the relay does not hear it until the webview's
`speak_stop` arrives. Until then the relay is still handing the cut turn's
sentences to a stopped player, and a sentence of the same turn would start it
again; so a cut turn is remembered and its later sentences are refused with
`dropped, !busy`, the answer that tells the relay the turn is over. The same
refusal covers a barge-in into the thinking: from a `speech-stop` until that
turn's `speech-end`, a turn the player has never seen is one that was opened
before the user spoke — the previous turn's answer, still being synthesised —
and its first sentence is refused and the turn remembered as cut. The answer to
the user's own turn is only asked for after the `speech-end`, so it is admitted.

Which turn a recogniser result belongs to is decided by its `.audioTimeRange`
against the turn's window on the same timeline (frames fed to the analyzer):
from the duck that opened the turn to the buffer on which the hangover expired,
with 300 ms of slack. A final inside the turn on the floor is sent with its
`speech-end`; one inside the turn just settled is a late `final`; one inside
neither — the playback leaking back up the microphone before the voice-
processing unit converged, or the room — is dropped, and so is anything left
unclaimed when a turn settles. That is what keeps the companion's own words out
of the user's transcript. The cost is the immunity window's: a sentence said
whole inside the first two seconds of a reply falls in no turn and is dropped
with the barge-in it never became (docs/33).

Nothing here is emitted before `start_conversation`'s response reaches the
webview, and nothing after `state { running: false }`: the gate shuts before
that event goes out, so a final the results task is delivering at that moment
finds it closed.

## On-device Kokoro (`src/kokoro`)

Kokoro-82M-v1.1-zh on the CPU through ONNX Runtime: misaki phonemes (the exact
string `kokoro.KPipeline` feeds the model, produced by the text front end) and
a voice in, 24 kHz mono float samples out, one sentence per call.

It is the only voice. `session::on_device_voice` is the one switch: with the
`kokoro` feature (src-tauri turns it on for iOS only) the session speaks
through `tts::kokoro::KokoroBackend`; without it (desktop, Android) a turn is
refused with "no voice on this device". The feature builds and links on Linux
x86_64 (ort's prebuilt static ONNX Runtime; `cargo test --features kokoro`
runs the real model there), but turning it on elsewhere would download weights
with no player to hear them.

- fp32 only, 4 intra-op threads, voice `zf_001` (`af_maple` for a sentence
  with no Chinese in it), all constants in `tts/kokoro.rs`. Text with any
  Chinese goes through `phonemize_zh`, English-only through `phonemize_en`.
  The floats are converted to the 16-bit PCM every backend hands the relay.
- Until the fp32 files are on disk every turn, cue and priming is refused with
  "download it in Settings → Optional → Voice output". Readiness is the
  downloader's size check (files only get their final name after the sha256
  matched), asked again per turn until it passes and then never again, so a
  download that finishes mid-session speaks from the next turn.
- The model loads once per process and stays (0.5-0.7 s, about 1 GB on an
  A16). It is warmed on a thread of its own when a call opens
  (`start_conversation`) and whenever a turn or cue asks for the backend, so the
  first sentence finds it loaded; building the session at startup does not
  load it.
- Each model call runs on a blocking thread. `max_in_flight` is 1, so the relay
  has one sentence out at a time and the next one is synthesised while the one
  before plays; a barge-in wastes at most the chunk being computed.
- The first sentence of a turn is already short: the webview's splitter cuts it
  at the first soft boundary (`SOFT_MIN_FIRST` in
  src/soul/voice/speech/split.ts), which on an A16 is about a second of
  compute for seven characters.

- Weights: `onnx-community/Kokoro-82M-v1.1-zh-ONNX` at revision
  `6cc0f0d2ebe369a68b0df87c2b65c1af8c0ac3e3` (Apache-2.0), files and sha256 in
  `plugins/voice-engine/kokoro-onnx/src/manifest.rs`. Fetched in the app, never bundled, into
  `<app local data>/voice-models/kokoro-v1.1-zh/<revision>/`, which is excluded
  from backup (`exclude_from_backup`, Swift) before the first byte lands.
- Runtime: `ort` 2.0.0-rc.13 behind the `kokoro` feature, which src-tauri turns
  on for iOS only. Its build script downloads pyke's prebuilt static ONNX
  Runtime 1.28 for the target and checks its sha256, so nothing is vendored.
- `Engine::load(model, threads)` then `Engine::synthesize(phonemes, &voice,
  speed)`. The style row is `voice[len(phonemes) - 1]` counted in chars;
  `voice::zh_speed` is the Chinese sample's speed rule.

Commands: `kokoro_status` (what is on disk, sizes only), `kokoro_download
{ variants: ["fp32" | "fp16" | "int8"] }` (background, resumes `.part` files
with `Range`, renames only after the sha256 matches; poll `kokoro_status`),
and `kokoro_bench { args }` (debug builds, iOS): for every downloaded variant
and thread count it reports load time, cold first call, per-sentence time to
audio, RTF and non-finite samples. From the Linux side:

    scripts/macos/webview-eval.py aeval 'const i = window.__TAURI_INTERNALS__.invoke;
      return await i("plugin:voice|kokoro_bench", { args: {
        phonemes: ["ㄋㄧ2ㄏㄠ3, 我3/ㄕ十4/ㄌㄨ2ㄇ应2."], threads: [1, 2, 4] } });' 900

The Linux comparison with PyTorch is the ignored test `engine::tests::linux_compare` in
kokoro-onnx (`cargo test --manifest-path plugins/voice-engine/Cargo.toml -p kokoro-onnx
--features ort -- --ignored linux_compare`, with `KOKORO_MANIFEST`);
the whole speaking path (text, phonemes, engine, PCM, a WAV per sentence, never
played) is `tts::kokoro::tests::end_to_end`, with `KOKORO_MODELS` and
`KOKORO_OUT`.
