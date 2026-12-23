// Room for the open menu. While the panel is open over the cutting view at home, the wedge on the
// table stands aside of it (`viewAside` in scene/view.ts) and goes home again as the panel closes,
// both as one short eased move of the view. A view the visitor has zoomed or moved is left alone.
// A resize or a new sheet sends the view home behind the panel; it is stood aside again at once.
// The move is given up the moment the stage plays anything (the unfold): the stage eases its own
// camera from wherever the view stands.

import { motion } from '../design/tokens.ts';
import { isHome, viewAside, type Area, type View, type ViewFrame } from '../scene/view.ts';

export interface MenuRoomPort {
  getFrame: () => ViewFrame | null;
  getView: () => View | null;
  setView: (view: View) => void;
  /** Calls back whenever the view or its frame changes; returns a function that stops it. */
  onViewChange: (listener: () => void) => () => void;
  /** True while the view is the cutting view at rest: cutting, and nothing playing on the stage. */
  steady: () => boolean;
  reducedMotion: () => boolean;
}

export interface MenuRoom {
  /** The open panel's box on the screen, at every change of it; null as the panel closes. */
  set: (panel: Area | null) => void;
  /** The view a move under way is heading for; null when none is. */
  resting: () => View | null;
  dispose: () => void;
}

const easeOut = (t: number): number => 1 - (1 - t) ** 3;

const near = (frame: ViewFrame, a: View, b: View): boolean => isHome({ ...frame, home: a }, b);

export function createMenuRoom(port: MenuRoomPort): MenuRoom {
  /** The open panel, while the wedge answers to it. */
  let panel: Area | null = null;
  /** True while the view is away from home on the panel's account. */
  let aside = false;
  /** True while this module itself sets the view. */
  let mine = false;
  let move: { from: View; to: View; start: number; request: number } | null = null;

  const put = (view: View): void => {
    mine = true;
    port.setView(view);
    mine = false;
  };

  const stop = (): void => {
    if (move) cancelAnimationFrame(move.request);
    move = null;
  };

  const step = (now: number): void => {
    if (!move) return;
    // The reveal has begun meanwhile: the view is the stage's now, and setting it would end the
    // reveal where it stands.
    if (!port.steady()) {
      move = null;
      aside = false;
      return;
    }
    if (move.start < 0) move.start = now;
    const t = Math.min(1, (now - move.start) / motion.menuAsideMs);
    const k = easeOut(t);
    const { from, to } = move;
    if (t >= 1) {
      move = null;
      put(to);
      return;
    }
    move.request = requestAnimationFrame(step);
    put({
      cx: from.cx + (to.cx - from.cx) * k,
      cy: from.cy + (to.cy - from.cy) * k,
      zoom: from.zoom + (to.zoom - from.zoom) * k,
    });
  };

  const go = (to: View): void => {
    stop();
    const frame = port.getFrame();
    const from = port.getView();
    if (!frame || !from || near(frame, from, to)) return;
    if (port.reducedMotion()) put(to);
    else move = { from, to, start: -1, request: requestAnimationFrame(step) };
  };

  // Someone else moved the view while the panel had it aside: a resize or a new sheet sent it home.
  const stopListening = port.onViewChange(() => {
    if (mine) return;
    stop();
    const frame = port.getFrame();
    const view = port.getView();
    if (!panel || !frame || !view) return;
    if (!port.steady() || !isHome(frame, view)) {
      aside = false;
      return;
    }
    const to = viewAside(frame, panel);
    aside = !near(frame, frame.home, to);
    if (aside) put(to);
  });

  return {
    set(next) {
      const frame = port.getFrame();
      const view = port.getView();
      if (!next) {
        // Told twice as the panel closes: the way home is already under way.
        if (!panel) return;
        const back = aside && frame !== null && port.steady();
        panel = null;
        aside = false;
        if (back && frame) go({ ...frame.home });
        else stop();
        return;
      }
      if (!frame || !view || !port.steady()) return;
      // Only a view that is at home, or away from it on the panel's account, is moved: one on its
      // way home from a panel just closed is the panel's still, and goes aside from where it is.
      if (!aside && !move && !isHome(frame, view)) return;
      panel = next;
      const to = viewAside(frame, next);
      const away = !near(frame, frame.home, to);
      if (away || aside || move) go(to);
      aside = away;
    },
    resting: () => (move ? { ...move.to } : null),
    dispose() {
      stop();
      stopListening();
    },
  };
}
