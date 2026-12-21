// The one store. It holds what the interface and the stage both read: the mode,
// the tool, the cutting history and the view. It holds no three.js object and knows
// nothing of the stage: the interface's conductor shows the store's paper there and plays
// each mode. `connectAutosave` opens a shared link if the address carries one, restores the
// saved work and saves the working document 300 ms after a change. A flake opened from a link
// is shown but never saved: the visitor's own work stays where it was until Make your own.

import { create } from 'zustand';
import { decode } from '../core/codec.ts';
import type { CutSource } from '../core/document.ts';
import {
  canRedo,
  canUndo,
  commit,
  newHistory,
  redo,
  undo,
  type History,
  type TriedCut,
} from '../core/history.ts';
import { PATTERN, type Motif } from '../core/patterns.ts';
import type { StampId } from '../core/stamps.ts';
import type { StrokeMode } from '../core/stroke.ts';
import type { SymmetryOrder } from '../core/symmetry.ts';
import {
  AUTOSAVE_MS,
  DEFAULT_SCISSORS_MODE,
  INTRO_SEEN_KEY,
  LINK_KEY,
  OPEN_REPLAY,
  SCISSORS_MODE_KEY,
} from './constants.ts';
import { loadWork, saveWork } from './db.ts';
import { historyInSlices } from './replay.ts';

/** `opening`: the page is reading a shared link; nothing can be cut until it shows or fails. */
export type Mode = 'opening' | 'cutting' | 'revealing' | 'present' | 'folding';
/** Where the document on show came from: the visitor's own work, or a shared link. */
export type Origin = 'work' | 'shared';
/** Why a shared link opened the app normally instead: malformed, or too heavy to replay in time. */
export type LinkProblem = 'bad' | 'heavy';

/** The encoded document in the page's address (`#f=…`), or null when there is none. */
function linkText(): string | null {
  try {
    const { hash } = window.location;
    return hash.startsWith(LINK_KEY) ? hash.slice(LINK_KEY.length) : null;
  } catch {
    return null;
  }
}

/** Takes the shared document out of the address, so a reload opens the visitor's own work. */
function clearLink(): void {
  try {
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, '', pathname + search);
  } catch {
    // An address that cannot be changed only means a reload opens the link again.
  }
}
export type ToolId = 'scissors' | 'stamp' | 'pattern';

/** The scissors mode kept from an earlier visit; storage that fails or holds nonsense gives the default. */
function loadScissorsMode(): StrokeMode {
  try {
    const kept = localStorage.getItem(SCISSORS_MODE_KEY);
    return kept === 'exact' || kept === 'smooth' ? kept : DEFAULT_SCISSORS_MODE;
  } catch {
    return DEFAULT_SCISSORS_MODE;
  }
}

/** Whether a cut was made on an earlier visit; storage that fails counts as not yet. */
function loadIntroSeen(): boolean {
  try {
    return localStorage.getItem(INTRO_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

/** The order the first sheet is folded to. */
export const DEFAULT_ORDER: SymmetryOrder = 6;

/** The sheet "Start a new one" replaced, kept so the toast's Undo can bring it back. */
export interface Discarded {
  before: History;
  /** The fresh history it was replaced with; Undo applies only while this is still current. */
  after: History;
}

export interface AppState {
  mode: Mode;
  tool: ToolId;
  /** How the scissors read a stroke: Smooth fits a clean line, Exact keeps the path as drawn. */
  scissorsMode: StrokeMode;
  /** True once any cut has been made, now or on an earlier visit: the first-visit labels fade. */
  introSeen: boolean;
  /** The stamp that is armed: tapping the paper places it. */
  stampId: StampId;
  /** The pattern options: motif, density 0 to 1, patch shape and the lattice angle in degrees. */
  patternMotif: Motif;
  patternDensity: number;
  patternShape: 'circle' | 'square';
  patternAngle: number;
  /** Confirms what a tool still holds pending; called before the flake unfolds. */
  settle: () => void;
  /** Makes one random cut (Surprise); does nothing until the interface has set it. */
  surprise: () => void;
  history: History;
  /** Where `history` came from; autosave keeps only the visitor's own work. */
  origin: Origin;
  /** The visitor's own work, held while a shared flake is on show; Make your own brings it back. */
  own: History | null;
  /** Set when a shared link could not be opened; the interface says so and clears it. */
  linkProblem: LinkProblem | null;
  discarded: Discarded | null;
  /** True once a flake has been unfolded in this session; the next reveal is the quicker one. */
  revealedThisSession: boolean;
  /** True when the reveal now showing is this flake's first: the card adds its once-only line. */
  firstReveal: boolean;
  /** True once the saved work has been looked for, so nothing is saved over it too early. */
  restored: boolean;
  /**
   * Adds a cut. `tried`, when given and tried on the history as it is now, is committed as it
   * is, so the cut is not worked out again.
   */
  commitCut: (source: CutSource, tried?: TriedCut) => void;
  undo: () => void;
  redo: () => void;
  /** Replaces the last cut with the same source keeping the other piece (`keep: 1`). */
  keepOther: () => void;
  /** The Unfold button: from cutting, starts the reveal. */
  unfold: () => void;
  /** Keep cutting: from the open flake, folds it back to the cutting view. */
  keepCutting: () => void;
  /** New snowflake: from the open flake, an uncut sheet that folds up to be cut. */
  newSnowflake: () => void;
  /**
   * Make your own: from a shared flake, folds it back and brings the visitor's own work (or an
   * uncut sheet) to be cut. Waits for nothing: does nothing until the saved work is restored.
   */
  makeYourOwn: () => void;
  clearLinkProblem: () => void;
  /** Replaces the document with an uncut sheet; work on the old one can be brought back. */
  startNew: (n?: SymmetryOrder) => void;
  /**
   * Changes the fold order from the menu. With no cuts the sheet simply changes; with cuts it
   * starts a new one and offers Undo. The same order does nothing.
   */
  setPoints: (n: SymmetryOrder) => void;
  /** Brings back the sheet "Start a new one" replaced, if it is still the current one. */
  undoNew: () => void;
  /** Lets go of the replaced sheet (the toast ran out). */
  dismissNew: () => void;
  setHistory: (history: History) => void;
  setTool: (tool: ToolId) => void;
  setStampId: (id: StampId) => void;
  setSettle: (settle: () => void) => void;
  setSurprise: (surprise: () => void) => void;
  setPattern: (
    options: Partial<
      Pick<AppState, 'patternMotif' | 'patternDensity' | 'patternShape' | 'patternAngle'>
    >,
  ) => void;
  /** Sets the scissors mode and keeps it for the next visit. */
  setScissorsMode: (mode: StrokeMode) => void;
  setMode: (mode: Mode) => void;
}

export const useStore = create<AppState>()((set, get) => ({
  mode: linkText() === null ? 'cutting' : 'opening',
  tool: 'scissors',
  scissorsMode: loadScissorsMode(),
  introSeen: loadIntroSeen(),
  stampId: 'circle',
  patternMotif: 'dots',
  patternDensity: PATTERN.defaultDensity,
  patternShape: 'circle',
  patternAngle: 0,
  settle: () => {},
  surprise: () => {},
  history: newHistory(DEFAULT_ORDER),
  origin: 'work',
  own: null,
  linkProblem: null,
  discarded: null,
  revealedThisSession: false,
  firstReveal: false,
  restored: false,
  commitCut: (source, tried) => {
    if (get().mode !== 'cutting') return;
    const h = get().history;
    set({ history: tried?.from === h ? tried.history : commit(h, source) });
    if (!get().introSeen) {
      set({ introSeen: true });
      try {
        localStorage.setItem(INTRO_SEEN_KEY, '1');
      } catch {
        // Storage that fails only means the labels may show again next visit.
      }
    }
  },
  unfold: () => {
    if (get().mode !== 'cutting') return;
    get().settle();
    if (get().mode !== 'cutting') return;
    set({ mode: 'revealing', firstReveal: !get().revealedThisSession, revealedThisSession: true });
  },
  keepCutting: () => {
    if (get().mode === 'present') set({ mode: 'folding' });
  },
  newSnowflake: () => {
    // A shared flake is not the visitor's work to replace: its card offers Make your own.
    if (get().mode !== 'present' || get().origin === 'shared') return;
    get().startNew();
    set({ mode: 'folding' });
  },
  makeYourOwn: () => {
    const { mode, origin, restored } = get();
    if (mode !== 'present' || origin !== 'shared' || !restored) return;
    set({ mode: 'folding' });
  },
  clearLinkProblem: () => set({ linkProblem: null }),
  undo: () => {
    const { history: h, discarded, mode } = get();
    if (mode !== 'cutting') return;
    // Straight after "Start a new one", with nothing cut since, Undo brings the old sheet back.
    if (discarded && discarded.after === h) get().undoNew();
    else set({ history: undo(h) });
  },
  redo: () => {
    if (get().mode === 'cutting') set({ history: redo(get().history) });
  },
  keepOther: () => {
    if (get().mode !== 'cutting') return;
    const h = get().history;
    const last = h.doc.cuts[h.doc.cuts.length - 1];
    if (!last || last.tool === 'pattern') return;
    set({ history: commit(undo(h), { ...last, keep: 1 }) });
  },
  startNew: (n) => {
    const { mode, origin } = get();
    if ((mode !== 'cutting' && mode !== 'present') || origin === 'shared') return;
    const before = get().history;
    const after = newHistory(n ?? before.doc.n);
    const work = canUndo(before) || canRedo(before);
    set({ history: after, discarded: work ? { before, after } : null, revealedThisSession: false });
  },
  setPoints: (n) => {
    if (get().mode !== 'cutting' || n === get().history.doc.n) return;
    get().startNew(n);
  },
  undoNew: () => {
    const { discarded, history } = get();
    if (get().mode === 'cutting' && discarded && discarded.after === history)
      set({ history: discarded.before, discarded: null });
  },
  dismissNew: () => set({ discarded: null }),
  setHistory: (history) => set({ history }),
  setTool: (tool) => set({ tool }),
  setStampId: (stampId) => set({ stampId }),
  setSettle: (settle) => set({ settle }),
  setSurprise: (surprise) => set({ surprise }),
  setPattern: (options) => set(options),
  setScissorsMode: (scissorsMode) => {
    set({ scissorsMode });
    try {
      localStorage.setItem(SCISSORS_MODE_KEY, scissorsMode);
    } catch {
      // Storage that fails only means the choice is not kept.
    }
  },
  setMode: (mode) => set({ mode }),
}));

export const selectCanUndo = (s: AppState): boolean => canUndo(s.history);
export const selectCanRedo = (s: AppState): boolean => canRedo(s.history);

/** The history the visitor's own work replays to, or undefined when there is none to use. */
async function ownHistory(live: () => boolean): Promise<History | null | undefined> {
  const record = await loadWork();
  if (!record || !live()) return undefined;
  try {
    // The visitor's own work is never given up, however long it takes.
    return await historyInSlices(record.doc, record.redo, {
      sliceMs: OPEN_REPLAY.sliceMs,
      abandonMs: Infinity,
      live,
    });
  } catch {
    // an unreadable saved document is left behind and overwritten by the next change
    return undefined;
  }
}

/**
 * Opens the page: a shared link first, read from the address before the saved work is restored,
 * then the saved work. A shared flake that decodes and replays in time is shown with the first
 * reveal and kept out of the saved work; one that does not opens the app normally with
 * `linkProblem` set. Either way the link leaves the address once it has been read.
 */
async function openPage(live: () => boolean): Promise<void> {
  const text = linkText();
  if (text === null) {
    const history = await ownHistory(live);
    if (!live()) return;
    useStore.setState(history ? { history, restored: true } : { restored: true });
    return;
  }
  const doc = await decode(text);
  let shared: History | null = null;
  let problem: LinkProblem = doc ? 'heavy' : 'bad';
  if (doc && live()) {
    try {
      shared = await historyInSlices(doc, [], { ...OPEN_REPLAY, live });
    } catch {
      problem = 'bad';
    }
  }
  if (!live()) return;
  clearLink();
  if (shared) {
    useStore.setState({ history: shared, origin: 'shared' });
    useStore.setState({ mode: 'revealing', firstReveal: true, revealedThisSession: true });
    const own = await ownHistory(live);
    if (live()) useStore.setState({ own: own ?? null, restored: true });
    return;
  }
  const own = await ownHistory(live);
  if (!live()) return;
  useStore.setState({
    ...(own ? { history: own } : {}),
    mode: 'cutting',
    restored: true,
    linkProblem: problem,
  });
}

/**
 * Opens the page (`openPage`) and then saves every change to the visitor's own work, 300 ms after
 * it. Returns a function that stops both. A stored document that fails its check (`loadWork`) or
 * its replay is dropped: the app opens on a fresh sheet and the next change overwrites it.
 * When a shared flake has folded back after Make your own, the visitor's work takes its place.
 */
export function connectAutosave(): () => void {
  let live = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    if (useStore.getState().origin !== 'work') return;
    const { doc, redo: undone } = useStore.getState().history;
    void saveWork({ doc, redo: undone });
  };
  const unsubscribe = useStore.subscribe((state, prev) => {
    if (state.origin === 'shared' && state.mode === 'cutting' && prev.mode === 'folding') {
      useStore.setState({
        history: state.own ?? newHistory(DEFAULT_ORDER),
        own: null,
        origin: 'work',
        revealedThisSession: false,
        firstReveal: false,
      });
      return;
    }
    if (!state.restored || state.origin !== 'work' || state.history === prev.history) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      save();
    }, AUTOSAVE_MS);
  });
  void openPage(() => live);
  // A change made just before the page goes away is saved at once.
  const flush = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    save();
  };
  window.addEventListener('pagehide', flush);
  return () => {
    live = false;
    clearTimeout(timer);
    window.removeEventListener('pagehide', flush);
    unsubscribe();
  };
}
