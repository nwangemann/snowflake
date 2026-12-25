// The conductor: the one place the store, the stage and the tools are wired together.
// - It shows the store's paper on the stage whenever the history changes: a single cut made lets
//   its pieces fall, a single cut taken back fades them in first (both briskly while Undo or Redo
//   is held), another sheet cross-fades.
// - It plays what a new mode asks of the stage and moves the mode on when that ends: the reveal
//   ends in the open flake (`present`), the fold-back in `cutting` (the store's `foldedBack`). A
//   flake opened from the shelf (`opening` to `present`) is shown open at once.
// - While the flake is open, the paper on show is the dialled order if there is one, else the
//   store's own: a change of it cross-fades from one open flake to the next, and nothing folds.
//   Leaving the open flake with another order on show puts the store's paper back first.
//   A decoration being tried is shown the same way. An earlier step of the flake (the card's row of
//   dots) comes from the papers the history holds, under its own shorter cross-fade, and only the
//   paper changes: the flake keeps the turn it has, and the snow burst goes on.
//   Keep it changes nothing on the stage: the paper it makes the work is the one on show.
// - It shows or hides the open flake's twin as the store's flag changes, under a short
//   cross-fade, and before a fold-back starts.
// - It gives the tools one life cycle (`Tool` in `tools/tool.ts`): the armed tool's input goes to
//   the pointer handler, a tool that is left is settled and cancelled, every tool is cancelled
//   when the mode leaves cutting, and all of them follow the view. The drag a tool reports
//   (`Tool.focus`) is what the loupe shows; the loupe follows the paper and the view.
// It knows the stage only through `StagePort`, so the interface layer imports no three.js. The
// reveal's frames and cues (`StagePort.onReveal`) are the one clock for whatever follows it.

import { changeBetween, currentPaper, type History } from '../core/history.ts';
import type { Region } from '../core/paper.ts';
import { startingShape } from '../core/shapes.ts';
import type { FoldPlan } from '../core/symmetry.ts';
import type { RevealEvent, RevealKind } from '../scene/reveal.ts';
import {
  selectNamed,
  selectShownPaper,
  useStore,
  type AppState,
  type Mode,
  type ToolId,
} from '../state/store.ts';
import { TWIN } from '../scene/layout.ts';
import { DIAL, POINTS_FADE_MS, STEPS, TRY } from './constants.ts';
import { NO_INPUT, type ToolInput } from './input/pointerInput.ts';
import type { DragFocus, Tool } from './tools/tool.ts';

/** What the conductor asks of the stage. */
export interface StagePort {
  setPaper: (region: Region, plan: FoldPlan) => void;
  crossfade: (ms: number) => void;
  /** `quick`: over before the next step of a held Undo or Redo. */
  dropScraps: (pieces: Region[], reduced: boolean, quick: boolean) => void;
  returnScraps: (pieces: Region[], quick: boolean) => Promise<void>;
  playReveal: (kind: RevealKind) => Promise<void>;
  beginPresent: () => void;
  /** Shows a paper as an open flake at once, with no reveal. */
  showOpen: (region: Region, plan: FoldPlan, fade?: number) => void;
  /** Shows or hides the open flake's twin, under a cross-fade of `fade` milliseconds. */
  setTwin: (on: boolean, fade?: number) => void;
  foldBack: () => Promise<void>;
  /** Jumps the reveal or the fold-back that is playing to its end; its promise resolves. */
  finishReveal: () => void;
  onViewChange: (listener: () => void) => () => void;
  /** Every frame of the reveal and the fold-back, and each reveal cue as it is passed. */
  onReveal: (listener: (event: RevealEvent) => void) => () => void;
}

/** Something on the overlay that follows the view and can be stopped, but is not a tool. */
export interface Companion {
  refresh: () => void;
  cancel: () => void;
  dispose: () => void;
}

export interface ConductorDeps {
  stage: StagePort;
  /**
   * False when the stage shows a paper the store does not hold (the dev fixture): the stage is
   * left alone and no tool is armed.
   */
  follow: boolean;
  tools: Readonly<Record<ToolId, Tool>>;
  /** Surprise: its line is drawn on the overlay, so it is cancelled and refreshed with the tools. */
  surprise: Companion & { run: () => void };
  /** The loupe: refreshed when the paper or the view changes, hidden with the tools. */
  loupe: Companion;
  /** The fold guides and first-visit labels: redrawn when the view changes. */
  guides: { redraw: () => void };
  /** Tells the pointer handler to give the rest of the gesture in progress to no tool. */
  abandonGesture: () => void;
  reducedMotion: () => boolean;
}

export interface Conductor {
  /** The armed tool's input; nothing outside cutting. The pointer handler reads it at each press. */
  armed: () => ToolInput;
  /** The drag in progress in any tool (a tray drag can outlast a tool change); null outside cutting. */
  focus: () => DragFocus | null;
  dispose: () => void;
}

const patternOptionsChanged = (s: AppState, p: AppState): boolean =>
  s.patternMotif !== p.patternMotif ||
  s.patternDensity !== p.patternDensity ||
  s.patternShape !== p.patternShape ||
  s.patternAngle !== p.patternAngle;

export function createConductor(deps: ConductorDeps): Conductor {
  const { stage, tools, surprise, follow } = deps;
  const all = Object.values(tools);

  // The store's hooks: Unfold and Surprise settle every tool; `R` and the button run Surprise.
  const store = useStore.getState();
  store.setSettle(() => {
    for (const tool of all) tool.settle();
  });
  store.setSurprise(() => surprise.run());

  const cancelAll = (): void => {
    for (const tool of all) tool.cancel();
    surprise.cancel();
    deps.loupe.cancel();
    deps.abandonGesture();
  };

  /** Leaving a tool confirms what it holds, then drops whatever is still in hand. */
  const leave = (tool: Tool): void => {
    tool.settle();
    tool.cancel();
    deps.loupe.cancel();
    deps.abandonGesture();
  };

  // The paper on the stage. An undo's fade still running is cut short by the next change.
  const show = (h: History): void => stage.setPaper(currentPaper(h), h.plan);
  let ticket = 0;
  let fading = false;
  const showChange = (state: AppState, prev: AppState): void => {
    // Another sheet (a new one, one brought back, or the visitor's own work taking the place of a
    // shared or shelf flake) shows as a cross-fade, not a cut (nothing moves under reduced motion).
    // As the page opens, saved work of the first sheet's own order and shape is simply there.
    const reshaped =
      state.history.doc.n !== prev.history.doc.n ||
      startingShape(state.history.doc) !== startingShape(prev.history.doc);
    const replaced =
      state.origin !== prev.origin ||
      (state.history.papers[0] !== prev.history.papers[0] && (prev.ready || reshaped));
    if (replaced && state.mode === 'cutting') {
      if (!deps.reducedMotion()) stage.crossfade(POINTS_FADE_MS);
    }
    ticket += 1;
    const mine = ticket;
    if (fading) show(prev.history);
    fading = false;
    if (state.mode === 'present' && prev.mode === 'opening') {
      stage.showOpen(currentPaper(state.history), state.history.plan);
      stage.beginPresent();
      return;
    }
    const change = changeBetween(prev.history, state.history);
    if (change?.kind === 'undo' && change.pieces.length > 0) {
      fading = true;
      void stage.returnScraps(change.pieces, state.stepping).then(() => {
        if (mine !== ticket) return;
        fading = false;
        show(useStore.getState().history);
      });
      return;
    }
    show(state.history);
    if (change) stage.dropScraps(change.pieces, deps.reducedMotion(), state.stepping);
  };

  const play = (mode: Mode, revealedBefore: boolean): void => {
    if (mode === 'revealing') {
      void stage.playReveal(revealedBefore ? 'later' : 'first').then(() => {
        // Unless the mode changed again meanwhile.
        if (useStore.getState().mode !== 'revealing') return;
        stage.beginPresent();
        useStore.setState({ mode: 'present' });
      });
    } else if (mode === 'folding') {
      void stage.foldBack().then(() => useStore.getState().foldedBack());
    }
  };

  /**
   * The open flake changing to another open flake: the dial turned, the dialed order kept or
   * put back, an earlier step of the flake shown or let go, a decoration tried or taken off, or any
   * of these left behind by Keep cutting or New. True when the stage has been dealt with. A twin that goes or comes with it
   * shares the one cross-fade; alone it has its own.
   */
  const showOpenChange = (state: AppState, prev: AppState): boolean => {
    if (prev.mode !== 'present') return false;
    const was = selectNamed(prev);
    const now = selectNamed(state);
    const staying = state.mode === 'present';
    const paper = selectShownPaper(state);
    const before = selectShownPaper(prev);
    // Leaving with a view on show: the stage holds a paper that is not the work's.
    const shown = paper !== before && (staying || before !== currentPaper(prev.history));
    if (shown && was === now && state.tried === prev.tried) {
      stage.crossfade(STEPS.fadeMs);
      stage.setPaper(paper, now.plan);
    } else if (shown) {
      const { fadeMs } = was !== now ? DIAL : TRY;
      stage.showOpen(paper, now.plan, fadeMs);
      if (staying) stage.beginPresent();
    }
    if (state.twin !== prev.twin) stage.setTwin(state.twin, shown ? 0 : TWIN.fadeMs);
    return staying;
  };

  if (follow) show(useStore.getState().history);
  const unsubscribe = useStore.subscribe((state, prev) => {
    if (state.tool !== prev.tool) leave(tools[prev.tool]);
    // Before the new mode plays, so a fold-back starts from the store's own paper.
    const shownOpen = follow && showOpenChange(state, prev);
    if (state.mode !== prev.mode) {
      if (prev.mode === 'cutting') cancelAll();
      if (follow) play(state.mode, prev.revealedThisSession);
    }
    // Saved work has come late: a stroke begun on the blank sheet is not for that paper.
    if (state.arrivals !== prev.arrivals && prev.ready) cancelAll();
    if (patternOptionsChanged(state, prev)) tools.pattern.refresh();
    if (follow && !shownOpen && state.history !== prev.history) showChange(state, prev);
    if (state.history !== prev.history) {
      deps.loupe.refresh();
      // Holes still pending are worked out from the paper: they follow it.
      for (const tool of all) tool.refresh();
    }
  });

  const stopView = stage.onViewChange(() => {
    deps.guides.redraw();
    for (const tool of all) tool.refresh();
    surprise.refresh();
    deps.loupe.refresh();
  });

  return {
    armed: () => {
      const { tool, mode, ready } = useStore.getState();
      return follow && ready && mode === 'cutting' ? tools[tool].input : NO_INPUT;
    },
    focus: () => {
      if (!follow || useStore.getState().mode !== 'cutting') return null;
      for (const tool of all) {
        const found = tool.focus();
        if (found) return found;
      }
      return null;
    },
    dispose: () => {
      unsubscribe();
      stopView();
      store.setSettle(() => {});
      store.setSurprise(() => {});
      surprise.dispose();
      deps.loupe.dispose();
      for (const tool of all) tool.dispose();
    },
  };
}
