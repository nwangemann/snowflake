// The one store. It holds what the interface and the stage both read: the mode,
// the tool, the cutting history and the view. It holds no three.js object.
// A single subscriber (see `connectStage`) pushes the current paper to the stage,
// and another saves the working document 300 ms after a change.

import { create } from 'zustand';
import type { CutSource } from '../core/document.ts';
import {
  canRedo,
  canUndo,
  changeBetween,
  commit,
  currentPaper,
  historyFromDocument,
  newHistory,
  redo,
  undo,
  type History,
} from '../core/history.ts';
import { PATTERN, type Motif } from '../core/patterns.ts';
import type { StampId } from '../core/stamps.ts';
import type { SymmetryOrder } from '../core/symmetry.ts';
import type { Stage } from '../scene/Stage.ts';
import type { StrokeMode } from '../core/stroke.ts';
import { POINTS_FADE_MS } from '../ui/constants.ts';
import { DEFAULT_SCISSORS_MODE } from '../ui/tools/constants.ts';
import { AUTOSAVE_MS, INTRO_SEEN_KEY, SCISSORS_MODE_KEY } from './constants.ts';
import { loadWork, saveWork } from './db.ts';

export type Mode = 'cutting' | 'revealing' | 'present' | 'folding';
export type Tool = 'scissors' | 'stamp' | 'pattern';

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
  tool: Tool;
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
  discarded: Discarded | null;
  /** True once a flake has been unfolded in this session; the next reveal is the quicker one. */
  revealedThisSession: boolean;
  /** True once the saved work has been looked for, so nothing is saved over it too early. */
  restored: boolean;
  commitCut: (source: CutSource) => void;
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
  setTool: (tool: Tool) => void;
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
  mode: 'cutting',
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
  discarded: null,
  revealedThisSession: false,
  restored: false,
  commitCut: (source) => {
    if (get().mode !== 'cutting') return;
    set({ history: commit(get().history, source) });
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
    if (get().mode === 'cutting') set({ mode: 'revealing', revealedThisSession: true });
  },
  keepCutting: () => {
    if (get().mode === 'present') set({ mode: 'folding' });
  },
  newSnowflake: () => {
    if (get().mode !== 'present') return;
    get().startNew();
    set({ mode: 'folding' });
  },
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
    if (get().mode !== 'cutting' && get().mode !== 'present') return;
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

/**
 * Shows the store's current paper on the stage whenever the history changes. A single cut
 * made lets its pieces fall; a single cut taken back fades them in on the paper first, and
 * the paper takes their place when they are in.
 */
export function connectStage(stage: Stage, reducedMotion: () => boolean): () => void {
  const show = (h: History) => stage.setPaper(currentPaper(h), h.plan);
  let ticket = 0;
  let fading = false;
  show(useStore.getState().history);
  return useStore.subscribe((state, prev) => {
    if (state.mode !== prev.mode) playMode(stage, state.mode, prev.revealedThisSession);
    if (state.history === prev.history) return;
    // A new fold order shows as a cross-fade, not a cut (nothing moves under reduced motion).
    if (state.history.doc.n !== prev.history.doc.n && state.mode === 'cutting') {
      if (!reducedMotion()) stage.crossfade(POINTS_FADE_MS);
    }
    ticket += 1;
    const mine = ticket;
    // A fade still running is cut short: the paper it was heading for is shown first.
    if (fading) show(prev.history);
    fading = false;
    const change = changeBetween(prev.history, state.history);
    if (change?.kind === 'undo' && change.pieces.length > 0) {
      fading = true;
      void stage.returnScraps(change.pieces).then(() => {
        if (mine !== ticket) return;
        fading = false;
        show(useStore.getState().history);
      });
      return;
    }
    show(state.history);
    if (change) stage.dropScraps(change.pieces, reducedMotion());
  });
}

/**
 * Plays what a new mode asks of the stage and, when it ends, moves on: the reveal ends in the
 * open flake (Present), the fold-back in cutting. A mode that changed again meanwhile wins.
 */
function playMode(stage: Stage, mode: Mode, revealedBefore: boolean): void {
  const next = (from: Mode, to: Mode, then?: () => void) => () => {
    if (useStore.getState().mode !== from) return;
    then?.();
    useStore.setState({ mode: to });
  };
  if (mode === 'revealing') {
    void stage
      .playReveal(revealedBefore ? 'later' : 'first')
      .then(next('revealing', 'present', () => stage.beginPresent()));
  } else if (mode === 'folding') {
    void stage.foldBack().then(next('folding', 'cutting'));
  }
}

/**
 * Restores the saved work (once) and then saves every change, 300 ms after it.
 * Returns a function that stops both. A stored document that fails to replay is dropped.
 */
export function connectAutosave(): () => void {
  let live = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    const { doc, redo: undone } = useStore.getState().history;
    void saveWork({ doc, redo: undone });
  };
  const unsubscribe = useStore.subscribe((state, prev) => {
    if (!state.restored || state.history === prev.history) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      save();
    }, AUTOSAVE_MS);
  });
  void loadWork().then((record) => {
    if (!live) return;
    let history: History | undefined;
    if (record) {
      try {
        history = historyFromDocument(record.doc, record.redo);
      } catch {
        // an unreadable saved document is left behind and overwritten by the next change
      }
    }
    useStore.setState(history ? { history, restored: true } : { restored: true });
  });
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
