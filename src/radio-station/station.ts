import type { PlaybackRate } from "../voice/playback";
import { Announcer, type AnnouncerOptions } from "./announcer";
import type {
  AnnouncerEvent,
  Program,
  StationSnapshot,
  UtteranceOutcome,
} from "./types";

export interface TuneOptions {
  startIndex?: number;
  autoplay?: boolean;
  duplex?: boolean;
}

export interface Station {
  tune(program: Program, options?: TuneOptions): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(index: number): Promise<void>;
  setRate(rate: PlaybackRate): Promise<void>;
  setDuplex(enabled: boolean): Promise<void>;
  submitUtterance(text: string): Promise<UtteranceOutcome | null>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
  syncFromNative(): Promise<void>;
  getSnapshot(): StationSnapshot;
  subscribe(fn: () => void): () => void;
  subscribeEvents(fn: (event: AnnouncerEvent) => void): () => void;
}

/**
 * Top-level Radio Station facade managing tuned programs, playback state,
 * Now Playing metadata, and subscriber notifications.
 */
export function createStation(options?: AnnouncerOptions): Station {
  const announcer = new Announcer(options);

  return {
    async tune(program: Program, tuneOptions: TuneOptions = {}): Promise<void> {
      await announcer.stop();
      announcer.load(program, tuneOptions.startIndex ?? 0);
      if (tuneOptions.duplex !== undefined) {
        await announcer.setDuplex(tuneOptions.duplex);
      }
      if (tuneOptions.autoplay !== false) {
        await announcer.play();
      }
    },
    play: () => announcer.play(),
    pause: () => announcer.pause(),
    seek: (index) => announcer.seek(index),
    setRate: (rate) => announcer.setRate(rate),
    setDuplex: (enabled) => announcer.setDuplex(enabled),
    submitUtterance: (text) => announcer.submitUtterance(text),
    stop: () => announcer.stop(),
    dispose: () => announcer.dispose(),
    syncFromNative: () => announcer.syncFromNative(),
    getSnapshot: () => announcer.getSnapshot(),
    subscribe: (fn) => announcer.subscribe(fn),
    subscribeEvents: (fn) => announcer.subscribeEvents(fn),
  };
}

export let radioStation: Station = createStation();

export async function resetRadioStation(): Promise<void> {
  await radioStation.dispose();
  radioStation = createStation();
}
