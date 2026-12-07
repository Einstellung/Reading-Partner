// The demo's voice call (docs/platform/726): the native voice plugin, faked at
// the host. The app's own call (session machine, cascade front, transcript
// threads, orb) runs unchanged on top. The reader's lines come from the
// scenario's voice.json, Lumen's from the same file through the faux model
// (ai.ts), and speaking takes as long as the line would at charsPerSecond.
// No microphone and no speech synthesis are touched.
import { setVoiceAnswer } from "./ai";
import { handleCommand } from "./host";
import type { ScenarioVoice } from "./scenario";
import { allowDemoVoiceCall } from "../platform/app/voice-capability";
import { setCallNarrating } from "../soul/voice/live/call-host";

type Event = Record<string, unknown> & { kind: string; turn: number };

/** What one envelope value covers, as the native player reports it. */
export const ENVELOPE_WINDOW_MS = 25;

/**
 * A spoken line's level, one value per window: a rise and fall per character
 * (one syllable each, in Chinese) at the line's speaking rate, each to its own
 * height, and quiet at punctuation and spaces, where a speaker pauses.
 */
export function speechEnvelopeFor(text: string, charsPerSecond: number, random: () => number): number[] {
  const characters = Array.from(text);
  const total = Math.max(600, (characters.length / charsPerSecond) * 1000);
  const per = total / Math.max(1, characters.length);
  const heights = characters.map((c) => (/[\s\p{P}]/u.test(c) ? 0 : 0.35 + random() * 0.5));
  const values: number[] = [];
  for (let at = 0; at < total; at += ENVELOPE_WINDOW_MS) {
    const i = Math.min(characters.length - 1, Math.floor(at / per));
    const phase = (at - i * per) / per;
    values.push(Number((heights[i] * Math.sin(Math.PI * phase) ** 0.7).toFixed(3)));
  }
  return values;
}

export function installDemoVoice(voice: ScenarioVoice): void {
  allowDemoVoiceCall();
  let channel: number | null = null;
  let index = 0;
  let running = false;
  let turn = 0;
  let utterance = 0;
  let speaking: { utterance: number; text: string; timer: number | null } | null = null;
  let cursor = 0;
  let timers: number[] = [];

  const send = (event: Event) => {
    if (channel === null) return;
    const callbacks = (window as unknown as { __TAURI_INTERNALS__: { runCallback: (id: number, d: unknown) => void } })
      .__TAURI_INTERNALS__;
    callbacks.runCallback(channel, { index: index++, message: event });
  };
  const later = (ms: number, run: () => void) => {
    timers.push(window.setTimeout(run, ms));
  };
  const msFor = (text: string) => Math.max(600, (text.length / voice.charsPerSecond) * 1000);

  // The reader's next line: the level moves while they talk, then the turn ends.
  const userSpeaks = () => {
    while (cursor < voice.lines.length && voice.lines[cursor].who !== "user") cursor++;
    const line = voice.lines[cursor];
    if (!line || !running) return;
    cursor++;
    turn++;
    const t = turn;
    later(line.pauseMs ?? 1200, () => {
      const total = msFor(line.text);
      for (let at = 0; at < total; at += 120) {
        later(at, () => send({ kind: "level", turn: t, value: 0.25 + Math.random() * 0.55 }));
      }
      const characters = Array.from(line.text);
      for (let i = 1; i <= characters.length; i++) {
        later((i - 1) * total / characters.length, () => {
          send({ kind: "speech-partial", turn: t, text: characters.slice(0, i).join("") });
        });
      }
      later(total, () => send({ kind: "level", turn: t, value: 0 }));
      later(total + 300, () => send({ kind: "speech-end", turn: t, text: line.text, silentMs: 700 }));
    });
  };

  // Lumen's line for whatever was just said: the script's next line when it is
  // Lumen's. When the next line is the reader's again, the turn is left to
  // replies.json, so a script can have the front reach for a tool there.
  setVoiceAnswer(() => {
    if (!running) return null;
    const line = voice.lines[cursor];
    if (!line || line.who !== "ai") return null;
    cursor++;
    return line.text;
  });

  const register = (args: Record<string, unknown>) => {
    if (args.event === "conversation") {
      channel = (args.handler as { id: number }).id;
      index = 0;
    }
    return null;
  };
  handleCommand("plugin:voice|register_listener", register);
  handleCommand("plugin:voice|registerListener", register);
  handleCommand("plugin:voice|remove_listener", () => null);
  handleCommand("plugin:voice|start_conversation", () => {
    if (voice.narrating) setCallNarrating(true);
    running = true;
    turn = 0;
    cursor = 0;
    later(0, () => send({ kind: "state", turn: 0, running: true, reason: "opened" }));
    return null;
  });
  handleCommand("plugin:voice|stop_conversation", () => {
    running = false;
    for (const t of timers) clearTimeout(t);
    timers = [];
    speaking = null;
    later(0, () => send({ kind: "state", turn, running: false, reason: "closed" }));
    return null;
  });
  handleCommand("plugin:voice|set_speech_volume", () => null);
  handleCommand("plugin:voice|prime_speech_cues", () => null);
  handleCommand("plugin:voice|speak_cue", () => null);
  handleCommand("plugin:voice|speak_begin", () => {
    utterance++;
    speaking = { utterance, text: "", timer: null };
    return utterance;
  });
  handleCommand("plugin:voice|speak_push", (args) => {
    if (speaking) speaking.text += String(args.text ?? "");
    return null;
  });
  handleCommand("plugin:voice|speak_close", () => {
    const said = speaking;
    if (!said) return null;
    const t = turn;
    // The mouth's envelope for the whole line, as the native player sends one
    // per sentence ahead of it being heard.
    const values = speechEnvelopeFor(said.text, voice.charsPerSecond, Math.random);
    later(0, () => send({ kind: "envelope", turn: t, utterance: said.utterance, sentence: 0, startsInMs: 0, windowMs: ENVELOPE_WINDOW_MS, values }));
    later(msFor(said.text), () => {
      if (speaking !== said) return;
      speaking = null;
      send({ kind: "spoken", turn: t, utterance: said.utterance, reason: "finished" });
      userSpeaks();
    });
    return null;
  });
  handleCommand("plugin:voice|speak_stop", () => {
    const said = speaking;
    speaking = null;
    return { utterance: said?.utterance ?? utterance, sentence: 0, positionMs: 0, durationMs: 0 };
  });
}
