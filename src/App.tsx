import { useCallback, useEffect, useRef, useState } from 'react';
import type { CutSource } from './core/document.ts';
import type { Place } from './core/drawing.ts';
import { currentPaper, type TriedCut } from './core/history.ts';
import { pickOf } from './core/naming.ts';
import { OFFERED_ORDERS, type SymmetryOrder } from './core/symmetry.ts';
import { exposeDebug } from './debug.ts';
import { showTrouble } from './fault.ts';
import { BARS, MAX_PIXEL_RATIO } from './scene/layout.ts';
import { createBackdropDriver } from './scene/backdropDriver.ts';
import { Stage } from './scene/Stage.ts';
import {
  barInsets,
  convexHull,
  freeCentre,
  paperToScreen,
  snowfallInsets,
  type Area,
  type Insets,
} from './scene/view.ts';
import { createConductor } from './ui/conductor.ts';
import { attachInput, type InputHandle } from './ui/input/pointerInput.ts';
import { attachTurnInput, type TurnPort } from './ui/input/turnInput.ts';
import { attachTurnKeys } from './ui/input/turnKeys.ts';
import { attachSkipInput } from './ui/input/skipInput.ts';
import { DECOR_STYLE, DECOR_STYLES } from './core/decor.ts';
import { Arrival, ArrivalSpoken } from './ui/Arrival.tsx';
import { Card } from './ui/Card.tsx';
import { UnfoldButton } from './ui/UnfoldButton.tsx';
import { Bar } from './ui/Bar.tsx';
import { Menu } from './ui/Menu.tsx';
import { createMenuRoom, type MenuRoom } from './ui/menuRoom.ts';
import { Messages } from './ui/Messages.tsx';
import { MuteButton } from './ui/MuteButton.tsx';
import { attachMuteKey, attachSoundPrepare, BELL_CHIMES, sound } from './ui/sound.ts';
import { OptionsStrip } from './ui/OptionsStrip.tsx';
import {
  ARRIVAL_VARS,
  BAR_VARS,
  NAME_VARS,
  STATE_VARS,
  MENU_VARS,
  TILE_VARS,
  SPOKEN,
  SURPRISE,
} from './ui/constants.ts';
import { attachInView } from './ui/input/inView.ts';
import { attachPress } from './ui/input/press.ts';
import { attachToolKeys } from './ui/input/toolKeys.ts';
import { attachHistoryKeys } from './ui/input/historyKeys.ts';
import { HistoryPair } from './ui/HistoryPair.tsx';
import { Notices } from './ui/Notices.tsx';
import { speak } from './ui/spoken.ts';
import { Spoken } from './ui/Spoken.tsx';
import { StageCanvas } from './ui/StageCanvas.tsx';
import { PiecesChip } from './ui/PiecesChip.tsx';
import { connectGuides } from './ui/guides.ts';
import { GuideOverlay } from './ui/tools/guideOverlay.ts';
import { createLateLoupe } from './ui/tools/lateLoupe.ts';
import type { DragFocus } from './ui/tools/tool.ts';
import { reducedMotion } from './ui/reducedMotion.ts';
import { connectShelf } from './ui/shelf.ts';
import { connectSnowfall } from './ui/snowfall.ts';
import { Toast } from './ui/Toast.tsx';
import { Tooltip } from './ui/Tooltip.tsx';
import { LinkNotice } from './ui/LinkNotice.tsx';
import { OtherTabNotice } from './ui/OtherTabNotice.tsx';
import { SaveNotice } from './ui/SaveNotice.tsx';
import type { Notice } from './ui/notice.ts';
import { answered, step, unfold } from './ui/answer.ts';
import { createScissors } from './ui/tools/scissors.ts';
import { createStamp, type Stamp } from './ui/tools/stamp.ts';
import type { Decorate } from './ui/tools/decorate.ts';
import { DECORATE } from './ui/tools/constants.ts';
import { rowStamp, shelfStyles, usualSpec } from './ui/tools/decorTile.ts';
import { createLateDecorate, type LatePart } from './ui/tools/lateDecorate.ts';
import { createLateSurprise } from './ui/tools/lateSurprise.ts';
import { StampOverlay } from './ui/tools/stampOverlay.ts';
import { ScissorsOverlay } from './ui/tools/scissorsOverlay.ts';
import {
  connectAutosave,
  selectIntro,
  selectSurpriseReady,
  useStore,
  type ToolId,
} from './state/store.ts';

const APP_VARS = {
  ...ARRIVAL_VARS,
  ...BAR_VARS,
  ...STATE_VARS,
  ...NAME_VARS,
  ...TILE_VARS,
  ...MENU_VARS,
};

/** In the dev server, `?fixture=<n>` asks for the fixture paper of an offered order. */
function fixtureOrder(): SymmetryOrder | null {
  if (!import.meta.env.DEV) return null;
  const n = Number(new URLSearchParams(window.location.search).get('fixture'));
  return OFFERED_ORDERS.find((order) => order === n) ?? null;
}

const store = () => useStore.getState();

/** True for the two tools of Decorate's late part. */
const decorates = (tool: ToolId): boolean => tool === 'decor' || tool === 'pattern';

const px = (value: string): number => Number.parseFloat(value) || 0;

/** The device's safe areas, read from an element padded by `env(safe-area-inset-*)`. */
function safeInsets(probe: HTMLElement | null): Insets {
  if (!probe) return { top: 0, right: 0, bottom: 0, left: 0 };
  const style = getComputedStyle(probe);
  return {
    top: px(style.paddingTop),
    right: px(style.paddingRight),
    bottom: px(style.paddingBottom),
    left: px(style.paddingLeft),
  };
}

/** A try that cut nothing: heard, and told to a screen reader where no message on screen says it. */
const missed = (line?: string) => (): void => {
  sound.noCut();
  if (line) speak(line);
};
const onMiss = missed();
const onNothing = missed(SPOKEN.nothing);
const onNoStroke = missed(SPOKEN.noStroke);

/** The four screen layers, back to front: backdrop, stage, overlay, controls. */
export function App() {
  const backdrop = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const chrome = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const safeProbe = useRef<HTMLDivElement>(null);
  // The stage, for the card's Save picture and the shelf's pictures; set while the stage is alive.
  const stageHandle = useRef<Stage | null>(null);
  const snapshot = useCallback(
    (width: number, height: number, fill?: number, twin?: boolean) =>
      stageHandle.current?.snapshot(width, height, fill, twin) ?? null,
    [],
  );
  // What moves the wedge on the table aside of the open menu; set while the stage is alive.
  const roomHandle = useRef<MenuRoom | null>(null);
  // Where the paper lies on the screen now, for a picture that is to land on it.
  const table = useCallback((): Place | null => {
    const frame = stageHandle.current?.getFrame();
    // A wedge on its way home from beside the menu is landed on where it will lie.
    const view = roomHandle.current?.resting() ?? stageHandle.current?.getView();
    return frame && view ? (p) => paperToScreen(frame, view, p) : null;
  }, []);
  // The open menu's box, so the wedge on the table can stand aside of it.
  const room = useCallback((panel: Area | null) => roomHandle.current?.set(panel), []);
  const [stampTool, setStampTool] = useState<Stamp | null>(null);
  // Decorate's late part and the tool made from it, once they are here.
  const [decorating, setDecorating] = useState<{ part: LatePart; tool: Decorate } | null>(null);
  const chromeHidden = useStore((s) => s.mode !== 'cutting');
  const toolNames = useStore((s) => s.toolNames);
  const cutter = useStore((s) => s.mode === 'cutting' && s.tool === 'scissors');
  const [notice, setNotice] = useState<Notice | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);

  useEffect(() => attachPress(), []);
  useEffect(() => attachInView(), []);

  useEffect(() => {
    const canvas = stage.current;
    if (!canvas) return;
    const view = new Stage(canvas, { reducedMotion, onTrouble: showTrouble });
    const menuRoom = createMenuRoom({
      getFrame: () => view.getFrame(),
      getView: () => view.getView(),
      setView: (next) => view.setView(next),
      onViewChange: (listener) => view.onViewChange(listener),
      steady: () => store().mode === 'cutting' && !view.isPlaying() && view.getUnfold() === 0,
      reducedMotion,
    });
    roomHandle.current = menuRoom;
    stageHandle.current = view;
    let live = true;
    const fixture = fixtureOrder();
    exposeDebug('store', useStore);
    let stopSave = () => {};
    let stopShelf = () => {};
    if (fixture === null) {
      // The working document is restored and then saved; the conductor shows it on the stage.
      stopSave = connectAutosave();
      // The shelf hears of a change before the conductor, made further down, shows it on the stage: it
      // may still have to draw the flake that is on show.
      stopShelf = connectShelf(snapshot);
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
    if (overlay.current && chrome.current && dock.current) {
      const port = { getFrame: () => view.getFrame(), getView: () => view.getView() };
      const commit = (source: CutSource, tried?: TriedCut) =>
        answered('snip', () => store().commitCut(source, tried));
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
        onMiss: onNothing,
        stampId: () => store().stampId,
        setStampId: (id) => store().setStampId(id),
        arm: () => store().setTool('stamp'),
      });
      // Decorate and the patterns arrive late, and draw where they would have from the start: under
      // whatever is added to the overlay from here on, the loupe among it.
      const svg = overlay.current;
      const host = chrome.current;
      const foot = dock.current;
      const mark = svg.appendChild(document.createComment('decorate'));
      /** The tool to go back to when Decorate does not arrive. */
      let before: ToolId = 'scissors';
      const late = createLateDecorate({
        make: (part) => {
          const decor = part.createDecorate({
            port,
            overlay: new part.DecorOverlay(svg, port, mark),
            host,
            dock: foot,
            history,
            commit,
            commitTried: (tried) => answered('snip', () => store().commitTried(tried)),
            setStyle: (style) => store().setDecorStyle(style),
            setSet: (set) => store().setDecorSet(set),
            set: () => ({ armed: store().decorSet, amount: store().decorSetAmount }),
            style: () => {
              const s = store();
              return {
                armed: s.decorStyle,
                first: shelfStyles(s.decorShelf)[0] ?? DECOR_STYLES[0],
              };
            },
            spec: (style, fresh) => {
              const s = store();
              const { shelf } = DECOR_STYLE[style];
              return usualSpec(style, {
                amount: s.decorAmount[shelf],
                depth: (fresh ? null : s.decorDepthNow) ?? s.decorDepth[shelf],
                stamp: rowStamp(s.stampId),
              });
            },
            setPending: (pending) => store().setDecorPending(pending),
            setDepth: (steps) => store().setDecorDepthNow(steps),
            where: () => store().decorWhere,
            setWhere: (where) => store().setDecorWhere(where),
            setWhereNow: (where) => store().setDecorWhereNow(where),
            brush: () => store().decorBrush,
            setBrush: (on) => store().setDecorBrush(on),
            say: (text) => setNotice({ kind: 'hint', text }),
            active: () =>
              store().tool === 'decor' && store().mode === 'cutting' && !view.isPlaying(),
            reducedMotion,
            onMiss,
          });
          return {
            decor,
            pattern: part.createPattern({
              port,
              overlay: new part.PatternOverlay(svg, port, mark),
              host,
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
              active: () => store().tool === 'pattern' && store().mode === 'cutting',
              reducedMotion,
              onMiss: onNothing,
            }),
          };
        },
        arrived: (part, tool) => setDecorating({ part, tool }),
        waiting: () => decorates(store().tool),
        missed: (again) => {
          store().setTool(before);
          onMiss();
          setNotice({ kind: 'hint', text: again ? DECORATE.lines.lateAgain : DECORATE.lines.late });
        },
      });
      const stopWanting = useStore.subscribe((state, prev) => {
        if (state.tool === prev.tool || !decorates(state.tool)) return;
        if (!decorates(prev.tool)) before = prev.tool;
        late.want();
      });
      const tools = {
        decor: late.decor,
        scissors: createScissors({
          port,
          overlay: new ScissorsOverlay(overlay.current, port),
          history,
          commit,
          mode: () => store().scissorsMode,
          // Until a first cut is made, a stroke that stops inside the paper still makes one.
          carry: () => (selectIntro(store()) ? 'any' : 'near'),
          notify: setNotice,
          reducedMotion,
          onMiss: (tangled) => (tangled ? onMiss : onNoStroke)(),
        }),
        stamp,
        pattern: late.pattern,
      };
      const surprise = createLateSurprise({
        port,
        svg: overlay.current,
        history,
        commit,
        enabled: () =>
          fixture === null &&
          store().mode === 'cutting' &&
          store().ready &&
          !view.isPlaying() &&
          view.getUnfold() === 0,
        settle: () => store().settle(),
        reducedMotion,
        held: () => selectSurpriseReady(store()),
        button: () => {
          const box = chrome.current?.querySelector('.surprise')?.getBoundingClientRect();
          return box ? [box.x + box.width / 2, box.y + box.height / 2] : null;
        },
        miss: (ready) => {
          if (store().surpriseMissed(ready)) {
            onMiss();
            setNotice({ kind: 'ready', history: store().history });
          } else onNothing();
        },
        refused: (again) => {
          // The button shakes as for any tap that cuts nothing.
          store().surpriseMissed(false);
          onMiss();
          setNotice({ kind: 'hint', text: again ? SURPRISE.lateAgain : SURPRISE.late });
        },
      });
      let input: InputHandle | null = null;
      // The loupe reads the drag in progress through the conductor, made just below.
      let lens: { focus: () => DragFocus | null } | null = null;
      const loupe = createLateLoupe(overlay.current, {
        port,
        paper: () => currentPaper(store().history),
        focus: () => lens?.focus() ?? null,
      });
      // After `connectShelf`: what listens to the store first hears first.
      const conductor = createConductor({
        stage: view,
        follow: fixture === null,
        tools,
        surprise,
        loupe,
        guides,
        abandonGesture: () => input?.abandon(),
        reducedMotion,
      });
      lens = conductor;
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
        () => (fixture === null ? { undo: () => step('undo'), redo: () => step('redo') } : {}),
      );
      const pointer = input;
      // The keys that change the sheet: only while it can be seen and cut, so never under a panel.
      const keysEnabled = () =>
        fixture === null &&
        !view.isPlaying() &&
        view.getUnfold() === 0 &&
        !document.querySelector('dialog[open]');
      const stopKeys = attachHistoryKeys({
        undo: (repeat) => step('undo', repeat),
        redo: (repeat) => step('redo', repeat),
        enabled: keysEnabled,
      });
      const stopToolKeys = attachToolKeys({
        setTool: (tool) => store().setTool(tool),
        unfold,
        surprise: () => store().surprise(),
        toggleMode: () => {
          const { tool, scissorsMode, setScissorsMode } = store();
          if (tool === 'scissors') setScissorsMode(scissorsMode === 'smooth' ? 'exact' : 'smooth');
        },
        enabled: keysEnabled,
      });
      const turn: TurnPort = {
        enabled: () => view.isPresenting() && store().mode === 'present',
        drag: (dx, dy, t) => view.presentDrag(dx, dy, t),
        release: (t) => view.presentRelease(t),
        zoom: (factor) => view.presentZoom(factor),
        reset: () => view.presentReset(),
      };
      const stopTurn = attachTurnInput(overlay.current, turn);
      const stopTurnKeys = attachTurnKeys({
        ...turn,
        enabled: () => turn.enabled() && !document.querySelector('dialog[open]'),
        coasts: () => !reducedMotion(),
      });
      // Any press or key while the reveal plays skips to the open flake.
      const stopSkip = attachSkipInput({
        enabled: () => store().mode === 'revealing' && view.isPlaying(),
        skip: () => view.skipReveal(),
      });
      stopInput = () => {
        stopSkip();
        stopTurn();
        stopTurnKeys();
        pointer.dispose();
        stopKeys();
        stopToolKeys();
      };
      stopConductor = () => {
        stopWanting();
        conductor.dispose();
        mark.remove();
        setDecorating(null);
        stopGuides();
        guides.destroy();
      };
    }

    // The backdrop follows the stage: the reveal's frames and the open flake's turn.
    const ground = backdrop.current;
    const driver = ground
      ? createBackdropDriver(ground, {
          freeCentre: (w, h) => freeCentre(w, h, barInsets(w, h, safeInsets(safeProbe.current))),
          openCentre: () => view.openCentre(),
          controls: (w, h) => snowfallInsets(w, h, safeInsets(safeProbe.current)),
          paper: () => {
            const frame = view.getFrame();
            const at = view.getView();
            if (!frame || !at) return null;
            return convexHull(store().history.plan.wedge.map((p) => paperToScreen(frame, at, p)));
          },
          reducedMotion,
          pixelRatio: () => Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
        })
      : null;
    const stopRevealFeed = driver ? view.onReveal(driver.onReveal) : () => {};
    const stopPoseFeed = driver ? view.onPose(driver.onPose) : () => {};
    const stopSnowfall = driver && fixture === null ? connectSnowfall(driver, view) : () => {};
    // The bell is the flake's own: the sound layer learns which as the flake starts to open.
    const stopSoundFeed = view.onReveal((event) => {
      if (event.type === 'cue' && event.cue.type === 'hush')
        sound.setChime(pickOf(store().history.doc, BELL_CHIMES.length, 'second'));
      sound.cue(event);
    });
    const stopMuteKey = attachMuteKey();
    const stopSoundPrepare = attachSoundPrepare();
    exposeDebug('sound', sound);
    exposeDebug('backdrop', driver);
    // `?perf`: frame time, draw calls and long tasks over the top of the screen.
    const host = canvas.parentElement;
    let stopPerf = () => {};
    if (host && new URLSearchParams(window.location.search).has('perf')) {
      void import('./ui/perfReadout.ts').then(({ attachPerfReadout }) => {
        if (live) stopPerf = attachPerfReadout(host, view.stats);
      });
    }
    // The open flake is framed clear of the card: the stage follows the card's box (as laid
    // out, whether shown or not). With its group open the card grows over the flake's edge for as
    // long as it is open, rather than move the flake.
    const card = document.querySelector<HTMLElement>('.card');
    const measureCard = () => {
      if (!card || card.querySelector('.card-more[open]')) return;
      view.setCard({
        x: card.offsetLeft,
        y: card.offsetTop,
        width: card.offsetWidth,
        height: card.offsetHeight,
      });
    };
    const cardObserver = new ResizeObserver(measureCard);
    if (card) cardObserver.observe(card);
    // Decorate's options stand taller on an upright phone: the paper makes room for them.
    const makeRoom = () =>
      view.setRoom(
        useStore.getState().tool === 'decor' && matchMedia(DECORATE.upright).matches
          ? BARS.tiles
          : 0,
      );
    const stopRoom = useStore.subscribe((state, prev) => {
      if (state.tool !== prev.tool) makeRoom();
    });
    const paint = () => {
      view.setInsets(safeInsets(safeProbe.current));
      makeRoom();
      measureCard();
      driver?.resize();
      view.resize();
    };
    paint();
    window.addEventListener('resize', paint);
    return () => {
      cardObserver.disconnect();
      stopRoom();
      stopPerf();
      live = false;
      stopRevealFeed();
      stopPoseFeed();
      stopSnowfall();
      stopSoundFeed();
      stopMuteKey();
      stopSoundPrepare();
      driver?.dispose();
      stopInput();
      stopConductor();
      stopSave();
      stopShelf();
      window.removeEventListener('resize', paint);
      window.removeEventListener('keydown', onKey);
      roomHandle.current = null;
      menuRoom.dispose();
      stageHandle.current = null;
      view.dispose();
    };
  }, [snapshot]);

  return (
    <main className="app" style={APP_VARS} data-tool-names={toolNames}>
      <div ref={safeProbe} className="safe-probe" aria-hidden="true" />
      <canvas ref={backdrop} className="layer backdrop" aria-hidden="true" />
      <StageCanvas ref={stage} />
      <svg ref={overlay} className="layer overlay" data-cutter={cutter} aria-hidden="true" />
      <div className="layer controls">
        <Tooltip />
        <ArrivalSpoken />
        <Spoken />
        <div ref={chrome} className="chrome" data-hidden={chromeHidden} inert={chromeHidden}>
          <Menu table={table} room={room} />
          <HistoryPair at="menu" />
          <MuteButton />
          <Bar />
          <OptionsStrip
            stamp={stampTool}
            decorate={decorating?.tool ?? null}
            late={decorating?.part ?? null}
          />
          <UnfoldButton />
          <div ref={dock} className="dock">
            <Arrival />
            <Messages>
              <Notices notice={notice} onDone={clearNotice} />
            </Messages>
            {decorating && <decorating.part.DecorSliders decorate={decorating.tool} />}
            <Messages>
              <PiecesChip />
              <Toast />
              <LinkNotice />
              <OtherTabNotice />
              <SaveNotice />
            </Messages>
          </div>
        </div>
        <Card snapshot={snapshot} />
      </div>
    </main>
  );
}
