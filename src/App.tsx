import { useCallback, useEffect, useRef, useState } from 'react';
import type { CutSource } from './core/document.ts';
import { OFFERED_ORDERS, type SymmetryOrder } from './core/symmetry.ts';
import { exposeDebug } from './debug.ts';
import { MAX_PIXEL_RATIO } from './scene/layout.ts';
import { DEFAULT_BACKDROP, paintBackdrop } from './scene/backdrop.ts';
import { Stage } from './scene/Stage.ts';
import { freeCentre } from './scene/view.ts';
import { createConductor } from './ui/conductor.ts';
import { attachInput, type InputHandle } from './ui/input/pointerInput.ts';
import { attachTurnInput } from './ui/input/turnInput.ts';
import { Card } from './ui/Card.tsx';
import { UnfoldButton } from './ui/UnfoldButton.tsx';
import { Bar } from './ui/Bar.tsx';
import { Menu } from './ui/Menu.tsx';
import { OptionsStrip } from './ui/OptionsStrip.tsx';
import { BAR_VARS } from './ui/constants.ts';
import { attachToolKeys } from './ui/input/toolKeys.ts';
import { attachHistoryKeys } from './ui/input/historyKeys.ts';
import { Notices } from './ui/Notices.tsx';
import { PiecesChip } from './ui/PiecesChip.tsx';
import { connectGuides } from './ui/guides.ts';
import { GuideOverlay } from './ui/tools/guideOverlay.ts';
import { Toast } from './ui/Toast.tsx';
import { createScissors, type Notice } from './ui/tools/scissors.ts';
import { createStamp, type Stamp } from './ui/tools/stamp.ts';
import { createPattern } from './ui/tools/pattern.ts';
import { createSurprise } from './ui/tools/surprise.ts';
import { PatternOverlay } from './ui/tools/patternOverlay.ts';
import { StampOverlay } from './ui/tools/stampOverlay.ts';
import { ScissorsOverlay } from './ui/tools/scissorsOverlay.ts';
import { connectAutosave, useStore } from './state/store.ts';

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

const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const store = () => useStore.getState();

/** The four screen layers, back to front: backdrop, stage, overlay, controls. */
export function App() {
  const backdrop = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const chrome = useRef<HTMLDivElement>(null);
  const [stampTool, setStampTool] = useState<Stamp | null>(null);
  const chromeHidden = useStore((s) => s.mode !== 'cutting');
  const intro = useStore((s) => !s.introSeen && s.history.doc.cuts.length === 0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);

  useEffect(() => {
    const canvas = stage.current;
    if (!canvas) return;
    const view = new Stage(canvas);
    let live = true;
    const fixture = fixtureOrder();
    exposeDebug('store', useStore);
    let stopSave = () => {};
    if (fixture === null) {
      // The working document is restored and then saved; the conductor shows it on the stage.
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

    // The tools, the guides and Surprise draw on the overlay; the conductor wires them to the
    // store and the stage. Pointer, wheel and keys move the cutting view and reach the armed
    // tool; nothing moves while the flake is open.
    let stopInput = () => {};
    let stopConductor = () => {};
    let stopGuides = () => {};
    if (overlay.current && chrome.current) {
      const port = { getFrame: () => view.getFrame(), getView: () => view.getView() };
      const commit = (source: CutSource) => store().commitCut(source);
      const history = () => store().history;
      const guides = new GuideOverlay(overlay.current, port);
      if (fixture === null) stopGuides = connectGuides(guides);
      const stamp = createStamp({
        port,
        overlay: new StampOverlay(overlay.current, port),
        host: chrome.current,
        surface: overlay.current,
        history,
        commit,
        notify: setNotice,
        reducedMotion,
        stampId: () => store().stampId,
        setStampId: (id) => store().setStampId(id),
        arm: () => store().setTool('stamp'),
      });
      const tools = {
        scissors: createScissors({
          port,
          overlay: new ScissorsOverlay(overlay.current, port),
          history,
          commit,
          mode: () => store().scissorsMode,
          notify: setNotice,
          reducedMotion,
        }),
        stamp,
        pattern: createPattern({
          port,
          overlay: new PatternOverlay(overlay.current, port),
          host: chrome.current,
          history,
          commit,
          options: () => {
            const s = store();
            return {
              motif: s.patternMotif,
              density: s.patternDensity,
              shape: s.patternShape,
              angle: s.patternAngle,
            };
          },
          reducedMotion,
        }),
      };
      const surprise = createSurprise({
        port,
        svg: overlay.current,
        history,
        commit,
        enabled: () =>
          fixture === null &&
          store().mode === 'cutting' &&
          !view.isPlaying() &&
          view.getUnfold() === 0,
        settle: () => store().settle(),
        reducedMotion,
      });
      let input: InputHandle | null = null;
      const conductor = createConductor({
        stage: view,
        follow: fixture === null,
        tools,
        surprise,
        guides,
        abandonGesture: () => input?.abandon(),
        reducedMotion,
      });
      setStampTool(stamp);
      input = attachInput(
        overlay.current,
        {
          getFrame: port.getFrame,
          getView: port.getView,
          setView: (next) => view.setView(next),
          enabled: () => !view.isPlaying() && view.getUnfold() === 0,
        },
        conductor.armed,
        () => (fixture === null ? { undo: store().undo, redo: store().redo } : {}),
      );
      const pointer = input;
      const stopKeys = attachHistoryKeys({
        undo: () => store().undo(),
        redo: () => store().redo(),
        enabled: () => fixture === null && !view.isPlaying() && view.getUnfold() === 0,
      });
      const stopToolKeys = attachToolKeys({
        setTool: (tool) => store().setTool(tool),
        unfold: () => store().unfold(),
        surprise: () => store().surprise(),
        toggleMode: () => {
          const { tool, scissorsMode, setScissorsMode } = store();
          if (tool === 'scissors') setScissorsMode(scissorsMode === 'smooth' ? 'exact' : 'smooth');
        },
        enabled: () =>
          fixture === null &&
          !view.isPlaying() &&
          view.getUnfold() === 0 &&
          !document.querySelector('dialog[open]'),
      });
      const stopTurn = attachTurnInput(overlay.current, {
        enabled: () => view.isPresenting() && store().mode === 'present',
        drag: (dx, dy, t) => view.presentDrag(dx, dy, t),
        release: (t) => view.presentRelease(t),
        zoom: (factor) => view.presentZoom(factor),
        reset: () => view.presentReset(),
      });
      stopInput = () => {
        stopTurn();
        pointer.dispose();
        stopKeys();
        stopToolKeys();
      };
      stopConductor = () => {
        conductor.dispose();
        stopGuides();
        guides.destroy();
      };
    }

    const paint = () => {
      const ground = backdrop.current;
      const ctx = ground?.getContext('2d');
      if (ground && ctx) {
        const { w, h, ratio } = fitCanvas(ground);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        // The lamp pool sits under the fitted wedge, the middle of the area the bars leave free.
        paintBackdrop(ctx, w, h, { ...DEFAULT_BACKDROP, center: freeCentre(w, h) });
      }
      view.resize();
    };
    paint();
    window.addEventListener('resize', paint);
    return () => {
      live = false;
      stopInput();
      stopConductor();
      stopSave();
      window.removeEventListener('resize', paint);
      window.removeEventListener('keydown', onKey);
      view.dispose();
    };
  }, []);

  return (
    <main className="app" style={BAR_VARS} data-intro={intro}>
      <canvas ref={backdrop} className="layer backdrop" aria-hidden="true" />
      <canvas ref={stage} className="layer stage" aria-hidden="true" />
      <svg ref={overlay} className="layer overlay" aria-hidden="true" />
      <div className="layer controls">
        <h1 className="visually-hidden">Snowflake</h1>
        <p className="visually-hidden">Cut the paper. Then unfold it.</p>
        <div ref={chrome} className="chrome" data-hidden={chromeHidden} inert={chromeHidden}>
          <Menu />
          <Bar />
          <OptionsStrip stamp={stampTool} />
          <UnfoldButton />
          <div className="dock">
            <Notices notice={notice} onDone={clearNotice} />
            <PiecesChip />
            <Toast />
          </div>
        </div>
        <Card />
      </div>
    </main>
  );
}
