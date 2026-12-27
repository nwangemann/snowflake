import type { StrokeMode } from '../core/stroke.ts';

/** Milliseconds between a change to the working document and its being saved. */
export const AUTOSAVE_MS = 300;

/**
 * Milliseconds the sheet waits, as the page opens, for the saved work to come back. After that it
 * can be cut, and work that comes later is put with the saved snowflakes if it has been.
 */
export const START_WAIT_MS = 2000;

/** The start of the localStorage keys under which a page leaves what it had not saved (`unsaved.ts`). */
export const UNSAVED_KEY = 'snowflake.unsaved.';

/**
 * The longest note, in characters, that is written again at every change. A longer one costs more
 * than a cut should wait for, and is written only as the page is hidden or closed.
 */
export const NOTE_NOW_CHARS = 200_000;

/**
 * Milliseconds before a change is tried again when it could not be saved because the work an
 * earlier visit left could not be read, or not be put aside. After the last of them the next change
 * tries again.
 */
export const SAVE_AGAIN_MS = [1000, 4000, 15000] as const;

/**
 * When something the visitor made has been nowhere on the device for this many looks in a row, one
 * every `everyMs`, they are told (`keeping.ts`): long enough for the first two of `SAVE_AGAIN_MS`.
 */
export const NOT_KEPT = {
  everyMs: 1000,
  looks: 5,
} as const;

/**
 * The Web Lock held by the one tab that saves the paper on the table. The name is frozen (ADR 0009):
 * an old and a new page side by side that asked for different ones would both save, and lose a paper.
 */
export const PAPER_LOCK = 'snowflake.paper';

/**
 * Milliseconds a tab waits for that lock before it takes the paper to be open in another tab. A
 * page that is loaded again gets the lock within a few, from the page it replaces.
 */
export const OTHER_TAB_MS = 2000;

/**
 * Milliseconds a tab that knew of another one holds the lock before it saves: the other may only be
 * loading its page again, and then has the lock back.
 */
export const RELOAD_MS = 2000;

/** The Web Lock and the channel of `dropped.ts`: every tab that deletes a record or puts any back uses them. */
export const DROPPED_CHANNEL = 'snowflake.dropped';

/**
 * Saved snowflakes that the browser has dropped (`dropped.ts`): the time between the two looks that
 * must agree, the time what another tab has told takes to arrive, and the waits before it is tried
 * again when storage did not take them back.
 */
export const DROPPED = {
  againMs: 1000,
  hearMs: 50,
  laterMs: [2000, 5000, 15000, 60000],
} as const;

/** The sessionStorage key set in the tab that saves as its page goes away. */
export const SAVED_HERE_KEY = 'snowflake.savedHere';

/** The sessionStorage key under which a tab that does not save leaves the paper it shows. */
export const SHOWN_KEY = 'snowflake.shown';

/** The sessionStorage key the fault page in `index.html` sets when a new sheet was chosen there. */
export const NEW_SHEET_KEY = 'snowflake.newSheet';

/** The localStorage key holding the scissors mode, `smooth` or `exact`. */
export const SCISSORS_MODE_KEY = 'snowflake.scissorsMode';

/** The localStorage key set once a first cut has been made: the first-visit labels then stay away. */
export const INTRO_SEEN_KEY = 'snowflake.introSeen';

/** The localStorage key set once a sheet has been unfolded: a phone's tools then go without names. */
export const UNFOLDED_KEY = 'snowflake.unfolded';

/** The scissors mode on a first visit, before the switch has been used. */
export const DEFAULT_SCISSORS_MODE: StrokeMode = 'smooth';

/** The localStorage key holding the sound choice, `on` or `off`. */
export const SOUND_KEY = 'snowflake.sound';

/** The localStorage key holding the initials for saved pictures; there is none until some are typed. */
export const INITIALS_KEY = 'snowflake.initials';

/** The localStorage key set while the browser has been asked to keep what is saved and has not answered. */
export const PROTECT_ASKED_KEY = 'snowflake.protectAsked';

/**
 * Asking the browser to keep what is saved: an answer within `quietMs` is the browser's own (no
 * visitor reads and answers a question that fast), and such a browser is asked again on a later
 * visit. A slower answer, or none, means the question went to the visitor: it is not put twice.
 */
export const PROTECT = {
  quietMs: 1000,
} as const;

/**
 * A copy of everything saved: the time the last changes have to reach storage before it is read (the
 * copy is given what has not by then), and the time the worker has to say that it runs, since its
 * file may come over a slow line. Neither the making nor the opening has a limit: a large copy takes
 * a phone long, and the page answers meanwhile.
 */
export const COPY_AWAY = {
  saveMs: 2_000,
  startMs: 10_000,
} as const;

/** The part of a share link's address that carries the document: `#f=` and the encoded text. */
export const LINK_KEY = '#f=';

/**
 * Replaying a document as the page opens (a shared link, the saved work): cuts are replayed in
 * slices of `sliceMs` of work with a turn for the page between them; a shared flake still
 * replaying after `abandonMs` is given up and the app opens normally. A shared flake is read and
 * replayed in a worker, which has `startMs` to say that it runs (its file may come over a slow line)
 * and `abandonMs` to read the link. It sends the cuts back `partCuts` to a message: eight of the longest
 * lines a link may hold take a slow phone about 50 ms to unpack.
 */
export const OPEN_REPLAY = {
  sliceMs: 30,
  abandonMs: 6000,
  startMs: 10_000,
  partCuts: 8,
} as const;

/**
 * The points dial: another fold order of the open flake is not offered when it leaves less than
 * `minShare` of the sheet, or less than `minOfSource` of what the flake's own order leaves,
 * whichever is the smaller.
 */
export const DIAL = {
  minShare: 0.1,
  minOfSource: 0.5,
} as const;
