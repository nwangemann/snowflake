import type { StrokeMode } from '../core/stroke.ts';

/** Milliseconds between a change to the working document and its being saved. */
export const AUTOSAVE_MS = 300;

/** The localStorage key holding the scissors mode, `smooth` or `exact`. */
export const SCISSORS_MODE_KEY = 'snowflake.scissorsMode';

/** The localStorage key set once a first cut has been made: the first-visit labels then stay away. */
export const INTRO_SEEN_KEY = 'snowflake.introSeen';

/** The scissors mode on a first visit, before the switch has been used. */
export const DEFAULT_SCISSORS_MODE: StrokeMode = 'smooth';

/** The localStorage key holding the sound choice, `on` or `off`. */
export const SOUND_KEY = 'snowflake.sound';
