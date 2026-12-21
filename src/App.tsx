import { useEffect, useRef } from 'react';
import { OFFERED_ORDERS, type SymmetryOrder } from './core/symmetry.ts';
import { exposeDebug } from './debug.ts';
import { MAX_PIXEL_RATIO } from './scene/layout.ts';
import { paintBackdrop } from './scene/backdrop.ts';
import { Stage } from './scene/Stage.ts';
import { attachInput } from './ui/input/pointerInput.ts';
import { connectAutosave, connectStage, useStore } from './state/store.ts';

/** In the dev server, `?fixture=<n>` asks for the fixture paper of an offered order. */
function fixtureOrder(): SymmetryOrder | null {
  if (!import.meta.env.DEV) return null;
  const n = Number(new URLSearchParams(window.location.search).get('fixture'));
  return OFFERED_ORDERS.find((order) => order === n) ?? null;
}

/** Sizes a canvas to its CSS box at the device pixel ratio; returns the CSS size. */
function fitCanvas(canvas: HTMLCanvasElement): { w: number; h: number; ratio: number } {
  const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = Math.max(1, Math.round(w * ratio));
  canvas.height = Math.max(1, Math.round(h * ratio));
  return { w, h, ratio };
}

/** The four screen layers, back to front: backdrop, stage, overlay, controls. */
export function App() {
  const backdrop = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const canvas = stage.current;
    if (!canvas) return;
    const view = new Stage(canvas);
    let live = true;
    const fixture = fixtureOrder();
    exposeDebug('store', useStore);
    let stopStage = () => {};
    let stopSave = () => {};
    if (fixture === null) {
      // The stage shows the store's paper; the working document is restored and then saved.
      stopStage = connectStage(view);
      stopSave = connectAutosave();
      exposeDebug('stage', view);
    } else {
      // Scripts wait for the stage on the handle, so it appears once the fixture is showing.
      void import('./scene/fixture.ts').then(({ fixturePaper }) => {
        if (!live) return;
        const { plan: fixturePlan, paper } = fixturePaper(fixture);
        view.setPaper(paper, fixturePlan);
        exposeDebug('stage', view);
      });
    }

    // With the fixture, `U` plays the reveal (the first of the session, then the quicker
    // later one) and, once it has played, folds the flake back.
    let revealed = false;
    let open = false;
    const onKey = (event: KeyboardEvent) => {
      if (fixture === null || event.key.toLowerCase() !== 'u' || view.isPlaying()) return;
      if (open) {
        open = false;
        void view.foldBack();
      } else {
        open = true;
        void view.playReveal(revealed ? 'later' : 'first');
        revealed = true;
      }
    };
    window.addEventListener('keydown', onKey);

    // Pointer, wheel and keys move the cutting view; nothing moves while the flake is open.
    const stopInput = overlay.current
      ? attachInput(overlay.current, {
          getFrame: () => view.getFrame(),
          getView: () => view.getView(),
          setView: (next) => view.setView(next),
          enabled: () => !view.isPlaying() && view.getUnfold() === 0,
        })
      : () => {};

    const paint = () => {
      const ground = backdrop.current;
      const ctx = ground?.getContext('2d');
      if (ground && ctx) {
        const { w, h, ratio } = fitCanvas(ground);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        paintBackdrop(ctx, w, h);
      }
      view.resize();
    };
    paint();
    window.addEventListener('resize', paint);
    return () => {
      live = false;
      stopInput();
      stopStage();
      stopSave();
      window.removeEventListener('resize', paint);
      window.removeEventListener('keydown', onKey);
      view.dispose();
    };
  }, []);

  return (
    <main className="app">
      <canvas ref={backdrop} className="layer backdrop" aria-hidden="true" />
      <canvas ref={stage} className="layer stage" aria-hidden="true" />
      <svg ref={overlay} className="layer overlay" aria-hidden="true" />
      <div className="layer controls">
        <h1 className="visually-hidden">Snowflake</h1>
        <p className="visually-hidden">Cut the paper. Then unfold it.</p>
      </div>
    </main>
  );
}
