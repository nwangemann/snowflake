// The one store. It holds what the interface and the stage both read: the mode,
// the tool, the cutting history and the view. It holds no three.js object.
// A single subscriber (see `connectStage`) pushes the current paper to the stage,
// and another saves the working document 300 ms after a change.

import { create } from 'zustand';
import type { CutSource } from '../core/document.ts';
import {
  canRedo,
  canUndo,
  commit,
  currentPaper,
  historyFromDocument,
  newHistory,
  redo,
  undo,
  type History,
} from '../core/history.ts';
import type { SymmetryOrder } from '../core/symmetry.ts';
import type { Stage } from '../scene/Stage.ts';
import { AUTOSAVE_MS } from './constants.ts';
import { loadWork, saveWork } from './db.ts';

export type Mode = 'cutting' | 'revealing' | 'present' | 'folding';
export type Tool = 'scissors' | 'stamp' | 'pattern';

/** The order the first sheet is folded to. */
export const DEFAULT_ORDER: SymmetryOrder = 6;

export interface AppState {
  mode: Mode;
  tool: Tool;
  history: History;
  /** True once the saved work has been looked for, so nothing is saved over it too early. */
  restored: boolean;
  commitCut: (source: CutSource) => void;
  undo: () => void;
  redo: () => void;
  /** Replaces the last cut with the same source keeping the other piece (`keep: 1`). */
  keepOther: () => void;
  /** Replaces the document with an uncut sheet. */
  startNew: (n?: SymmetryOrder) => void;
  setHistory: (history: History) => void;
  setTool: (tool: Tool) => void;
  setMode: (mode: Mode) => void;
}

export const useStore = create<AppState>()((set, get) => ({
  mode: 'cutting',
  tool: 'scissors',
  history: newHistory(DEFAULT_ORDER),
  restored: false,
  commitCut: (source) => set({ history: commit(get().history, source) }),
  undo: () => set({ history: undo(get().history) }),
  redo: () => set({ history: redo(get().history) }),
  keepOther: () => {
    const h = get().history;
    const last = h.doc.cuts[h.doc.cuts.length - 1];
    if (!last || last.tool === 'pattern') return;
    set({ history: commit(undo(h), { ...last, keep: 1 }) });
  },
  startNew: (n) => set({ history: newHistory(n ?? get().history.doc.n) }),
  setHistory: (history) => set({ history }),
  setTool: (tool) => set({ tool }),
  setMode: (mode) => set({ mode }),
}));

export const selectCanUndo = (s: AppState): boolean => canUndo(s.history);
export const selectCanRedo = (s: AppState): boolean => canRedo(s.history);

/** Shows the store's current paper on the stage whenever the history changes. */
export function connectStage(stage: Stage): () => void {
  const show = (h: History) => stage.setPaper(currentPaper(h), h.plan);
  show(useStore.getState().history);
  return useStore.subscribe((state, prev) => {
    if (state.history !== prev.history) show(state.history);
  });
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
    if (record) {
      try {
        useStore.setState({ history: historyFromDocument(record.doc, record.redo) });
      } catch {
        // an unreadable saved document is left behind and overwritten by the next change
      }
    }
    useStore.setState({ restored: true });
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
