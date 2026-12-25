// Sound: every voice is synthesised with Web Audio (no files), quiet, and muted from one switch.
// - The voices (`VOICES`) are plain functions that schedule nodes on any `BaseAudioContext`, so
//   an `OfflineAudioContext` can render each one for a check. All their numbers are in
//   `VOICE`, beside them.
// - Making the context can hold the page for a long frame (the browser opens the audio device),
//   so it is made while the page is idle soon after it loads (`prepare`), unless the sound is
//   off; otherwise on the first sound asked for. Made ahead, it is suspended (silent, no audio
//   thread running) until the next press that counts as a gesture (`wake`, a pointer lifted or
//   a key) or the first sound resumes it. No sound plays while muted.
// - The reveal's sounds follow its cue list (`RevealCueEvent`, from `Stage.onReveal`), never
//   timers of their own. Cues that arrive together (a skip, or the reduced-motion reveal, which
//   publishes them all at one frame) would pile their sounds up, so a batch plays only the voice
//   of its last cue: the Present bell.
// - The bell is the open flake's own: its three notes are one of the ten rising threes of a
//   five-note scale (`BELL_CHIMES`), told to the layer as the flake starts to open (`setChime`).
//   The same flake always rings the same; no flake rings a note outside the scale.
// - The tick (`tick`) is the one thing here that is felt, not heard: a short vibration where the
//   browser has one, behind the same switch.
// - Mute ramps the master gain to 0 over `MUTE_RAMP_S` and is kept in localStorage.

import type { RevealEvent } from '../scene/reveal.ts';
import { SOUND_KEY } from '../state/constants.ts';
import { KEYS } from './constants.ts';

/** The master gain every voice goes through. */
export const MASTER_GAIN = 0.18;

/** Seconds the master gain takes to reach 0 (or back) when the mute switch moves. */
export const MUTE_RAMP_S = 0.06;

/**
 * When the context is made after loading: at the first idle moment, or after `idleTimeoutMs`
 * at the latest; where the browser has no idle callback, `fallbackMs` after start-up.
 */
export const SOUND_PREPARE = { idleTimeoutMs: 2000, fallbackMs: 500 } as const;

/** Every number a voice uses. Levels are fractions of the master gain's full scale. */
export const VOICE = {
  noiseSeconds: 1,
  noiseSeed: 0x5eed,
  snip: {
    bursts: [
      { at: 0, hz: 3200, level: 1 },
      { at: 0.03, hz: 4400, level: 0.6 },
    ],
    q: 1.2,
    seconds: 0.045,
    attack: 0.002,
  },
  /** Undo is the snip's two bursts in reverse order, Redo the snip; each at this share of it. */
  undo: { share: 0.7 },
  redo: { share: 0.8 },
  noCut: { hz: 220, seconds: 0.03, level: 0.3, attack: 0.004 },
  swish: { seconds: 0.5, level: 0.5, lowFrom: 600, lowTo: 1800, curvePoints: 64 },
  settle: { hz: 160, seconds: 0.08, level: 0.4, attack: 0.004 },
  chime: { hz: 392, fifthHz: 588, fifthDb: -8, attack: 0.02, seconds: 1.6, level: 0.6 },
  bell: {
    /** One gentle scale, low to high: C, D, E, G and A (C major pentatonic from C5). */
    scale: [523, 587, 659, 784, 880],
    /** How many of its notes a bell rings, always rising. */
    notes: 3,
    /** The bell before any flake has opened: C, E, G. */
    plain: [0, 2, 3],
    gapSeconds: 0.11,
    partial: 2.76,
    partialDb: -14,
    seconds: 1.8,
    level: 0.35,
    attack: 0.01,
  },
  /** The floor an exponential decay runs down to. */
  floor: 0.001,
  /**
   * After a voice's length, in seconds: an exponential decay ramps from its floor to silence over
   * `release`; a noise source stops `release` after, an oscillator `stop` after, so neither clicks.
   */
  tail: { release: 0.01, stop: 0.02 },
} as const;

/** A voice schedules its nodes into `out`, starting at `at` (context time). */
export type Voice = (ctx: BaseAudioContext, out: AudioNode, at: number, noise: AudioBuffer) => void;

const dbToGain = (db: number): number => 10 ** (db / 20);

/** A second of white noise from a seeded generator, so a render is the same every time. */
export function makeNoise(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.round(ctx.sampleRate * VOICE.noiseSeconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let state = VOICE.noiseSeed;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    data[i] = state / 0x80000000 - 1;
  }
  return buffer;
}

/** A gain node that rises to `level` in `attack` seconds and falls to 0 by `seconds`. */
function envelope(
  ctx: BaseAudioContext,
  at: number,
  level: number,
  attack: number,
  seconds: number,
  curve: 'linear' | 'exponential',
): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + attack);
  if (curve === 'linear') gain.gain.linearRampToValueAtTime(0, at + seconds);
  else {
    gain.gain.exponentialRampToValueAtTime(level * VOICE.floor, at + seconds);
    gain.gain.linearRampToValueAtTime(0, at + seconds + VOICE.tail.release);
  }
  return gain;
}

function tone(
  ctx: BaseAudioContext,
  hz: number,
  at: number,
  seconds: number,
  into: AudioNode,
): void {
  const osc = ctx.createOscillator();
  osc.frequency.value = hz;
  osc.connect(into);
  osc.start(at);
  osc.stop(at + seconds + VOICE.tail.stop);
}

/** The scissors' two bursts of noise at `share` of their level, in `order`. */
function blades(share: number, order: 'closing' | 'opening'): Voice {
  return (ctx, out, at, noise) => {
    const { bursts, q, seconds, attack } = VOICE.snip;
    const sounds = order === 'closing' ? bursts : bursts.toReversed();
    sounds.forEach((burst, index) => {
      const start = at + bursts[index]!.at;
      const source = ctx.createBufferSource();
      source.buffer = noise;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = burst.hz;
      band.Q.value = q;
      const gain = envelope(ctx, start, burst.level * share, attack, seconds, 'linear');
      source.connect(band).connect(gain).connect(out);
      source.start(start);
      source.stop(start + seconds + VOICE.tail.release);
    });
  };
}

const snip = blades(1, 'closing');
const undo = blades(VOICE.undo.share, 'opening');
const redo = blades(VOICE.redo.share, 'closing');

const noCut: Voice = (ctx, out, at) => {
  const { hz, seconds, level, attack } = VOICE.noCut;
  const gain = envelope(ctx, at, level, attack, seconds, 'linear');
  gain.connect(out);
  tone(ctx, hz, at, seconds, gain);
};

const swish: Voice = (ctx, out, at, noise) => {
  const { seconds, level, lowFrom, lowTo, curvePoints } = VOICE.swish;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.setValueAtTime(lowFrom, at);
  low.frequency.linearRampToValueAtTime(lowTo, at + seconds);
  // Sine-shaped: 0 → level → 0 over the half period.
  const curve = new Float32Array(curvePoints);
  for (let i = 0; i < curvePoints; i++)
    curve[i] = level * Math.sin((Math.PI * i) / (curvePoints - 1));
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.setValueCurveAtTime(curve, at, seconds);
  source.connect(low).connect(gain).connect(out);
  source.start(at);
  source.stop(at + seconds + VOICE.tail.release);
};

const settle: Voice = (ctx, out, at) => {
  const { hz, seconds, level, attack } = VOICE.settle;
  const gain = envelope(ctx, at, level, attack, seconds, 'exponential');
  gain.connect(out);
  tone(ctx, hz, at, seconds, gain);
};

const chime: Voice = (ctx, out, at) => {
  const { hz, fifthHz, fifthDb, attack, seconds, level } = VOICE.chime;
  const gain = envelope(ctx, at, level, attack, seconds, 'exponential');
  gain.connect(out);
  tone(ctx, hz, at, seconds, gain);
  const fifth = ctx.createGain();
  fifth.gain.value = dbToGain(fifthDb);
  fifth.connect(gain);
  tone(ctx, fifthHz, at, seconds, fifth);
};

/** Every way to pick `count` of the places 0 to `of` − 1 in rising order, lowest first. */
function risingSets(of: number, count: number, from = 0): number[][] {
  if (count === 0) return [[]];
  const sets: number[][] = [];
  for (let first = from; first <= of - count; first++)
    for (const rest of risingSets(of, count - 1, first + 1)) sets.push([first, ...rest]);
  return sets;
}

/**
 * The bells there are: every rising three of the scale's notes, as places in `VOICE.bell.scale`.
 * A flake rings the one its hash picks, by the remainder of how many there are, so the length and
 * the order of this list are a file format, frozen with the name lists: neither the scale's count
 * of notes nor a bell's may change.
 */
export const BELL_CHIMES: readonly (readonly number[])[] = risingSets(
  VOICE.bell.scale.length,
  VOICE.bell.notes,
);

/** The place of the plain bell (C, E, G) among `BELL_CHIMES`. */
export const PLAIN_CHIME = BELL_CHIMES.findIndex((set) => set.join() === VOICE.bell.plain.join());

/** The bell that rings the notes of `BELL_CHIMES[which]` (the plain one for a number outside it). */
export function bellOf(which: number): Voice {
  const places = BELL_CHIMES[which] ?? VOICE.bell.plain;
  return (ctx, out, at) => {
    const { scale, gapSeconds, partial, partialDb, seconds, level, attack } = VOICE.bell;
    places.forEach((place, index) => {
      const note = scale[place]!;
      const start = at + index * gapSeconds;
      const gain = envelope(ctx, start, level, attack, seconds, 'exponential');
      gain.connect(out);
      tone(ctx, note, start, seconds, gain);
      const upper = ctx.createGain();
      upper.gain.value = dbToGain(partialDb);
      upper.connect(gain);
      tone(ctx, note * partial, start, seconds, upper);
    });
  };
}

const bell = bellOf(PLAIN_CHIME);

/** The voices by name. */
export const VOICES = { snip, undo, redo, noCut, swish, settle, chime, bell } as const;
export type VoiceName = keyof typeof VOICES;

/** The longest a voice sounds, in seconds, for a render long enough to hold it. */
export function voiceLength(name: VoiceName): number {
  switch (name) {
    case 'snip':
    case 'undo':
    case 'redo':
      return VOICE.snip.bursts[1].at + VOICE.snip.seconds;
    case 'noCut':
      return VOICE.noCut.seconds;
    case 'swish':
      return VOICE.swish.seconds;
    case 'settle':
      return VOICE.settle.seconds;
    case 'chime':
      return VOICE.chime.seconds;
    case 'bell':
      return VOICE.bell.seconds + VOICE.bell.gapSeconds * (VOICE.bell.notes - 1);
  }
}

/** The voices a reveal cue sounds; the burst is silent. */
const voiceOf = (event: RevealEvent): VoiceName[] => {
  if (event.type !== 'cue') return [];
  switch (event.cue.type) {
    case 'hush':
      return ['chime'];
    case 'foldEnd':
      return ['swish', 'settle'];
    case 'present':
      return ['bell'];
    default:
      return [];
  }
};

/** The tick a finger feels on a device that vibrates, in milliseconds. */
export const TICK_MS = 8;

export interface SoundDeps {
  createContext: () => AudioContext;
  read: () => string | null;
  write: (value: string) => void;
  /** Vibrates for so many milliseconds; missing where the browser cannot. */
  vibrate?: (ms: number) => void;
}

/**
 * The browser's vibration, on Android; iOS has none. The browser refuses it, with a line in the
 * console, until the page has been tapped once, so it is not asked before then.
 */
const vibration = (): Pick<SoundDeps, 'vibrate'> =>
  typeof navigator.vibrate === 'function'
    ? {
        vibrate: (ms) => {
          if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(ms);
        },
      }
    : {};

const browserDeps = (): SoundDeps => ({
  createContext: () => new AudioContext(),
  read: () => {
    try {
      return localStorage.getItem(SOUND_KEY);
    } catch {
      return null;
    }
  },
  write: (value) => {
    try {
      localStorage.setItem(SOUND_KEY, value);
    } catch {
      // Storage that fails only means the choice is forgotten next visit.
    }
  },
  ...vibration(),
});

export interface Sound {
  /** Makes the context ahead of the first sound, unless the sound is off. */
  prepare: () => void;
  /** Resumes a context that is suspended (call it from a gesture); true once it runs. */
  wake: () => boolean;
  /** A cut was made. */
  snip: () => void;
  /** A step was undone. */
  undo: () => void;
  /** A step was done again. */
  redo: () => void;
  /** A light touch in the hand where the device vibrates; the mute switch stops it too. */
  tick: () => void;
  /** A tool's attempt cut nothing. */
  noCut: () => void;
  /** The reveal passed a cue; cues arriving together play only the last one's voice. */
  cue: (event: RevealEvent) => void;
  /** Which of `BELL_CHIMES` the bell rings from now on: the flake that is opening's own. */
  setChime: (which: number) => void;
  muted: () => boolean;
  setMuted: (muted: boolean) => void;
  toggle: () => void;
  /** Calls `listener` whenever the mute choice changes; returns the way to stop. */
  subscribe: (listener: () => void) => () => void;
  /** The master gain's current value (0 while muted, once the ramp ends). */
  level: () => number;
}

/** The sound layer: one lazily made context, one master gain, one mute switch. */
export function createSound(deps: SoundDeps = browserDeps()): Sound {
  let muted = deps.read() === 'off';
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  const listeners = new Set<() => void>();
  let batch: RevealEvent[] = [];
  let ring = PLAIN_CHIME;

  const ramp = (): void => {
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const param = master.gain;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(muted ? 0 : MASTER_GAIN, now + MUTE_RAMP_S);
  };

  /** Makes the context on first use and, with `resume`, wakes it; null when the browser has none. */
  const ensure = (resume = true): AudioContext | null => {
    if (!ctx) {
      try {
        ctx = deps.createContext();
      } catch {
        return null;
      }
      master = ctx.createGain();
      master.gain.value = muted ? 0 : MASTER_GAIN;
      master.connect(ctx.destination);
      noise = makeNoise(ctx);
    }
    if (resume && ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  };

  const play = (...names: VoiceName[]): void => {
    if (muted) return;
    const context = ensure();
    if (!context || !master || !noise) return;
    for (const name of names) {
      const voice = name === 'bell' ? bellOf(ring) : VOICES[name];
      voice(context, master, context.currentTime, noise);
    }
  };

  const flush = (): void => {
    const last = batch[batch.length - 1];
    batch = [];
    if (last) play(...voiceOf(last));
  };

  const setMuted = (next: boolean): void => {
    if (next === muted) return;
    muted = next;
    deps.write(muted ? 'off' : 'on');
    ensure();
    ramp();
    for (const listener of listeners) listener();
  };

  return {
    prepare: () => {
      if (muted || ctx) return;
      // Made ahead, it rests until a gesture or a sound wakes it.
      const made = ensure(false);
      if (made?.state === 'running') void made.suspend().catch(() => {});
    },
    wake: () => {
      if (!ctx) return false;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      return ctx.state === 'running';
    },
    snip: () => play('snip'),
    undo: () => play('undo'),
    redo: () => play('redo'),
    tick: () => {
      if (!muted) deps.vibrate?.(TICK_MS);
    },
    noCut: () => play('noCut'),
    cue: (event) => {
      if (event.type !== 'cue') return;
      batch.push(event);
      if (batch.length === 1) queueMicrotask(flush);
    },
    setChime: (next) => {
      ring = next;
    },
    muted: () => muted,
    setMuted,
    toggle: () => setMuted(!muted),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    level: () => master?.gain.value ?? (muted ? 0 : MASTER_GAIN),
  };
}

/** The app's one sound layer. */
export const sound = createSound();

const prepareSound = (): void => sound.prepare();

/**
 * Prepares `sound` once the page is idle after loading, then wakes it at each lifted pointer
 * or key press until it runs. Returns the way to stop.
 */
export function attachSoundPrepare(target: Window = window): () => void {
  const options = { capture: true, passive: true } as const;
  const wake = (): void => {
    if (sound.wake()) stopWaking();
  };
  const stopWaking = (): void => {
    target.removeEventListener('pointerup', wake, options);
    target.removeEventListener('keydown', wake, options);
  };
  target.addEventListener('pointerup', wake, options);
  target.addEventListener('keydown', wake, options);
  let cancel: () => void;
  if (typeof target.requestIdleCallback === 'function') {
    const id = target.requestIdleCallback(prepareSound, { timeout: SOUND_PREPARE.idleTimeoutMs });
    cancel = () => target.cancelIdleCallback(id);
  } else {
    const id = target.setTimeout(prepareSound, SOUND_PREPARE.fallbackMs);
    cancel = () => target.clearTimeout(id);
  }
  return () => {
    cancel();
    stopWaking();
  };
}

/** `M` toggles the mute from anywhere but a text field; returns the way to stop. */
export function attachMuteKey(target: Sound = sound): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
    if (event.key.toLowerCase() !== KEYS.mute) return;
    const el = event.target;
    if (
      el instanceof HTMLElement &&
      (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
    )
      return;
    event.preventDefault();
    target.toggle();
  };
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
