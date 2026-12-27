import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { currentPaper, hasUserCuts } from '../core/history.ts';
import { startingShape, userCuts } from '../core/shapes.ts';
import { documentId, nameOf, type FlakeName } from '../core/naming.ts';
import { OFFERED_ORDERS, type SymmetryOrder } from '../core/symmetry.ts';
import { countOf, madeAt, selectNamed, useStore } from '../state/store.ts';
import { attachSwipe } from './cardSwipe.ts';
import { CardLabel } from './CardLabel.tsx';
import {
  CARD,
  DIAL,
  DRAWING_LABEL,
  GLYPHS,
  LABEL,
  PICTURE,
  PLAY,
  POINTS_TILE,
  PRINT,
  SAVE_NEWS,
  SHARE,
  SHARED_CARD,
  SHELF,
  STEPS,
  TWIN_LABEL,
} from './constants.ts';
import {
  BackIcon,
  DeleteIcon,
  OutlineIcon,
  PictureIcon,
  PrinterIcon,
  ScissorsIcon,
  ShareIcon,
  SheetIcon,
  TwinIcon,
  WallpaperIcon,
} from './icons.tsx';
import { fetchCardPart, useCardPart } from './lateCard.ts';
import { keptInitials } from './initials.ts';
import { attachMoreBelow } from './moreBelow.ts';
import { saveDrawing, savePicture, type PictureSize, type Snapshot } from './picture.ts';
import { PointsTile } from './PointsTile.tsx';
import { useSaveNews } from './saveNews.ts';
import { linkFor, shareLink, shareMessage } from './share.ts';
import { dateText, keepShown, ofFinished } from './shelf.ts';
import { SoundToggle } from './SoundToggle.tsx';

const today = (): string => dateText(Date.now());

/**
 * One of the card's actions: its glyph over its word. `primary` gives it the amber outline, and
 * `row` lays it out as a single line across the card, the glyph beside the word.
 */
function Tile({
  glyph,
  label,
  primary = false,
  row = false,
  onPress,
  ref,
}: {
  glyph: ReactNode;
  label: string;
  primary?: boolean;
  row?: boolean;
  onPress: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      className="card-button card-tile"
      data-primary={primary}
      data-row={row || undefined}
      onClick={onPress}
    >
      {glyph}
      <span>{label}</span>
    </button>
  );
}

/**
 * One row of the card's group: a glyph, a name and a short line under it. With `checked` given it
 * is a switch, and shows which way it is set at its end.
 */
function Row({
  glyph,
  label,
  line,
  checked,
  onPress,
}: {
  glyph: ReactNode;
  label: string;
  line: string;
  checked?: boolean;
  onPress: () => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      className="card-button card-row"
      role={checked === undefined ? undefined : 'switch'}
      aria-checked={checked}
      aria-labelledby={`${id}-label`}
      aria-describedby={`${id}-line`}
      onClick={onPress}
    >
      {glyph}
      <span className="card-row-words">
        <span id={`${id}-label`}>{label}</span>
        <span id={`${id}-line`} className="card-row-line">
          {line}
        </span>
      </span>
      {checked !== undefined && <span className="card-switch" aria-hidden="true" />}
    </button>
  );
}

/**
 * The card shown with the open flake: its label (`CardLabel`), the actions as tiles (`Tile`), and
 * the group "Play with it". It is a non-modal panel, so the flake behind it stays turnable. A
 * bottom sheet on a phone, a panel at the right on a wide screen or a phone on its side. The top
 * (`.card-grip`: the handle, the sound switch in its corner and the label) stays put, and only what
 * is under it (`.card-body`) scrolls. Swiping the top down (or the handle) hides the card; a tap or a
 * swipe up on the small handle left brings it back. A sheet with nothing cut but its starting shape gets a short line and
 * Keep cutting alone. Focus moves to Keep cutting when it opens. Share sends the flake's link
 * (made as the card opens, so the tap shares at once) and says "Link copied" when it went to the
 * clipboard, or that the flake is too detailed for a link. A flake opened from someone's link
 * reads "Someone made this for you." and offers Make your own (which folds it back and brings the
 * visitor's own work) and Save picture. Save picture (on every card) saves the open flake as a
 * square picture, drawn by `snapshot`. A flake opened from the shelf offers Save picture, Share,
 * Keep cutting (it becomes the paper being cut), Delete, and Back to your paper. A flake on the
 * shelf shows the date it was first unfolded, any other today's.
 *
 * How it grew (`GrowthDots`), on the visitor's own card from two cuts: a row of dots at the top of
 * the scrolling part, one slider over the cuts, that shows the open flake as it was after each.
 * The name, the number, the link, the pictures, the drawing and the template stay the finished
 * flake's while a step shows.
 *
 * "Play with it" is a titled disclosure on the visitor's own card, a list of sections; opened, it
 * is brought to the top of the scrolling part. First the points dial: the same cuts folded to each
 * offered order as five small `PointsTile`s in the flake's starting shape, the flake staying open.
 * The name, the number, Share, the pictures, the drawing and the template all follow the order on
 * show. Save this one puts the order on show on the shelf with its picture and is dimmed once it
 * is there; the paper being cut is never replaced by the dial. An order the cuts cannot make is
 * dimmed, and says so when pressed. Then Twin, a switch that shows or hides a second, ice-blue
 * copy of the flake behind it: the pictures include it while it shows, the drawing, the template,
 * the link and the shelf never do. Then the initials for the pictures (`InitialsField`), which
 * every picture of the visitor's own snowflakes carries. Then three keepsakes, each a row (`Row`) with a glyph and a
 * line: Save wallpaper (the picture as a phone wallpaper), Print template (the browser's print
 * dialog on the template, which stands in for the screen in print for as long as the card is
 * open) and Save drawing (the flake's outline as an SVG file).
 */
export function Card({ snapshot: draw }: { snapshot: Snapshot }) {
  // A picture is of the finished flake, whatever view of it is on show.
  const snapshot = useMemo(() => ofFinished(draw), [draw]);
  const mode = useStore((s) => s.mode);
  const open = mode === 'present';
  // The dots, Try a border and the print template, which are not in the first load.
  const late = useCardPart(open);
  const work = useStore((s) => s.history);
  // What is on show: the dialed order, if any, else the flake as it was cut.
  const history = useStore(selectNamed);
  const dialled = history !== work;
  const orders = useStore((s) => (s.orders?.of === s.history ? s.orders.made : null));
  const prepareOrders = useStore((s) => s.prepareOrders);
  const showOrder = useStore((s) => s.showOrder);
  const keepAsPaper = useStore((s) => s.keepAsPaper);
  const twin = useStore((s) => s.twin);
  const setTwin = useStore((s) => s.setTwin);
  const step = useStore((s) => s.step);
  const { doc } = history;
  const keepCutting = useStore((s) => s.keepCutting);
  const newSnowflake = useStore((s) => s.newSnowflake);
  const makeYourOwn = useStore((s) => s.makeYourOwn);
  const shared = useStore((s) => s.origin === 'shared');
  const fromShelf = useStore((s) => s.origin === 'shelf');
  const closeFlake = useStore((s) => s.closeFlake);
  const deleteFlake = useStore((s) => s.deleteFlake);
  const [hidden, setHidden] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [dragY, setDragY] = useState<number | null>(null);
  const [liftY, setLiftY] = useState<number | null>(null);
  const grip = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const reopen = useRef<HTMLButtonElement>(null);
  const keepOrder = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // The dial's tiles show the sheet the flake was cut from, at each order.
  const shape = useMemo(() => startingShape(work.doc), [work.doc]);
  const empty = !hasUserCuts(history);
  const cuts = useMemo(() => userCuts(doc), [doc]);
  const title = useMemo(() => nameOf(doc), [doc]);
  const id = useMemo(() => documentId(doc), [doc]);
  const shelf = useStore((s) => s.shelf);
  const highest = useStore((s) => s.highest);
  // The dial only shows another view of the flake that was cut, so its count is the flake's own. One
  // that storage would not take has none.
  const refused = useStore((s) => s.refusedFlake);
  const count = useMemo(
    () =>
      shelf && !shared && refused !== documentId(work.doc)
        ? countOf(work.doc, shelf, highest)
        : null,
    [shelf, shared, refused, work.doc, highest],
  );
  // As the card leaves it keeps its number, though the flake may just have been deleted.
  const [nth, setNth] = useState(count);
  if (mode !== 'folding' && nth !== count) setNth(count);
  const keeps = useStore((s) => s.shelf !== null);
  const onShelf = useStore((s) => s.shelf?.some((flake) => flake.id === id) ?? false);
  const opened = useStore((s) => s.opened?.createdAt);
  const made = useMemo(() => opened ?? madeAt(doc, shelf ?? []), [opened, doc, shelf]);
  // The link for the document on show, made ahead of the tap; null inside: too large to share.
  const [link, setLink] = useState<{ doc: typeof doc; value: string | null } | null>(null);
  // The message after a tap on Share; a new object each time, so a repeat starts its time afresh.
  const [message, setMessage] = useState<{ text: string } | null>(null);
  const news = useSaveNews(open && !empty && !shared && !fromShelf);
  const said = message?.text ?? (news && SAVE_NEWS[news === 'paper' ? 'card' : news]);

  // Each opening starts with the card shown and the group shut (state reset during render, React's
  // pattern for it) and Keep cutting focused.
  // Today's date is read afresh at each opening and kept while closed, so the card's size does not
  // change as it opens (the stage frames the open flake clear of it).
  const [date, setDate] = useState(today);
  const [wasOpen, setWasOpen] = useState(open);
  // The name that sets in letter by letter: the one a reveal has just ended on, until it is all there.
  const [arriving, setArriving] = useState<FlakeName | null>(null);
  const [wasMode, setWasMode] = useState(mode);
  if (mode !== wasMode) {
    setWasMode(mode);
    setArriving(open && wasMode === 'revealing' ? title : null);
  }
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setHidden(false);
      setDragY(null);
      setDate(today());
    } else {
      setMessage(null);
      setPlaying(false);
    }
  }

  // With the group open, the flake's other orders are worked out ahead of the dial, so one that
  // cannot be made is dimmed before it is pressed.
  useEffect(() => {
    if (open && playing && hasUserCuts(work)) void prepareOrders();
  }, [open, playing, work, prepareOrders]);

  useEffect(() => {
    if (!open || empty || shared) return;
    let live = true;
    void linkFor(doc).then((value) => {
      if (live) setLink({ doc, value });
    });
    return () => {
      live = false;
    };
  }, [open, empty, shared, doc]);

  useEffect(() => {
    if (message === null) return;
    const timer = setTimeout(() => setMessage(null), SHARE.messageMs);
    return () => clearTimeout(timer);
  }, [message]);

  // One picture at a time: a second press while one is being made does nothing.
  const saving = useRef(false);
  const save = async (size: PictureSize) => {
    if (saving.current) return;
    saving.current = true;
    try {
      // Someone else's snowflake is not signed with the visitor's initials.
      const initials = shared ? '' : keptInitials();
      const outcome = await savePicture(snapshot, size, title.name, title.label, twin, initials);
      if (outcome === 'failed') setMessage({ text: PICTURE.failed });
    } finally {
      saving.current = false;
    }
  };

  const savePictureNow = () => void save('square');

  // Opened, the group comes to the top of the scrolling part, so what it holds is in view on a
  // sheet too short to show it under the actions. Where it shows as it is, its title stays under
  // the pointer: a second press there closes it.
  const togglePlay = (group: HTMLDetailsElement) => {
    setPlaying(group.open);
    const scroller = body.current;
    if (!group.open || !scroller) return;
    const { top, bottom } = scroller.getBoundingClientRect();
    const at = group.getBoundingClientRect().top;
    const { sheet, hanging } = CARD.groupShowsPx;
    if (bottom - at >= (window.matchMedia(CARD.hangs).matches ? hanging : sheet)) return;
    scroller.scrollTop += at - top - parseFloat(getComputedStyle(scroller).paddingTop);
    // With very large words the card itself scrolls too.
    scroller.scrollIntoView({ block: 'nearest' });
  };

  const templateRefused = useRef(false);
  const printTemplate = async () => {
    // Printed without the template, the page would be empty.
    if (!late) {
      try {
        await fetchCardPart();
      } catch {
        setMessage({ text: templateRefused.current ? PRINT.lateAgain : PRINT.late });
        templateRefused.current = true;
        return;
      }
      await new Promise((drawn) => setTimeout(drawn));
    }
    try {
      window.print();
    } catch {
      setMessage({ text: PRINT.failed });
    }
  };

  const remove = async () => {
    if (!(await deleteFlake())) setMessage({ text: SHELF.removeFailed });
  };

  const dial = async (n: SymmetryOrder) => {
    // An order pressed before it was worked out can still turn out to be one the cuts cannot make.
    if (orders?.[n] === null || !(await showOrder(n))) setMessage({ text: DIAL.refused(n) });
  };

  // Once another order is on show, the dial is in view on a short sheet, and the button that
  // keeps the order in any case. This waits for the order: its name can be longer or shorter and
  // leave the scrolling part less room, or more.
  useEffect(() => {
    if (history === work) return;
    keepOrder.current?.parentElement?.scrollIntoView({ block: 'nearest' });
    keepOrder.current?.scrollIntoView({ block: 'nearest' });
  }, [history, work]);

  // The order on show is saved and becomes the paper at once, so Keep cutting folds what is
  // shown; "Saved." waits for storage to answer, and is not said to a card that has closed.
  const keepThisOne = () => {
    if (!dialled || onShelf) return;
    const saved = keeps ? keepShown(snapshot, doc) : Promise.resolve(false);
    keepAsPaper();
    void saved.then((ok) => {
      if (useStore.getState().mode === 'present')
        setMessage({ text: ok ? DIAL.kept : SHELF.noStorage });
    });
  };

  const share = async () => {
    const value = link?.doc === doc ? link.value : await linkFor(doc);
    const text = shareMessage(await shareLink(value, title.name));
    setMessage(text === null ? null : { text });
  };
  useEffect(() => {
    if (open) keep.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    const el = grip.current;
    if (!el) return;
    return attachSwipe(el, 'down', {
      move: setDragY,
      end: (hides) => {
        setDragY(null);
        if (hides) setHidden(true);
      },
    });
  }, []);

  const show = useCallback(() => {
    setHidden(false);
    requestAnimationFrame(() => keep.current?.focus({ preventScroll: true }));
  }, []);

  useEffect(() => {
    const el = reopen.current;
    if (!el) return;
    return attachSwipe(el, 'up', {
      move: (travel) => setLiftY(Math.min(travel, CARD.swipePx)),
      end: (shows) => {
        setLiftY(null);
        if (shows) show();
      },
    });
  }, [show]);

  useEffect(() => (body.current ? attachMoreBelow(body.current) : undefined), []);

  const hide = () => {
    setHidden(true);
    // The handle that brings it back takes focus, so the keyboard is never stranded.
    requestAnimationFrame(() => reopen.current?.focus({ preventScroll: true }));
  };

  const shown = open && !hidden;
  return (
    <>
      <section
        className="card"
        data-open={shown}
        data-hidden={open && hidden}
        data-dragging={dragY !== null}
        style={dragY !== null ? { transform: `translateY(${dragY}px)` } : undefined}
        inert={!shown}
        aria-label="Your snowflake"
      >
        <div ref={grip} className="card-grip">
          <button type="button" className="card-handle" aria-label="Hide card" onClick={hide}>
            <span className="card-handle-bar" />
          </button>
          <SoundToggle className="card-sound" />
          {empty && !shared ? (
            <p className="card-line">A fresh sheet. Fold it back and try a cut.</p>
          ) : (
            <CardLabel
              history={history}
              title={title}
              over={shared ? SHARED_CARD.line : nth === null ? null : LABEL.count(nth)}
              date={made === undefined ? date : dateText(made)}
              drawn={mode !== 'cutting' && mode !== 'opening'}
              arriving={arriving === title}
              onArrived={() => setArriving(null)}
            />
          )}
        </div>
        <div ref={body} className="card-body">
          {late && !shared && !fromShelf && cuts >= STEPS.fromCuts && (
            <late.GrowthDots cuts={cuts} step={step} />
          )}
          {shared ? (
            <div className="card-actions" data-shared="true">
              <Tile
                ref={keep}
                glyph={<SheetIcon />}
                label={SHARED_CARD.makeYourOwn}
                primary
                onPress={makeYourOwn}
              />
              <Tile glyph={<PictureIcon />} label="Save picture" onPress={savePictureNow} />
            </div>
          ) : (
            <div className="card-actions" data-empty={empty} data-shelf={fromShelf}>
              {!empty && (
                <>
                  <Tile
                    glyph={<PictureIcon />}
                    label="Save picture"
                    primary
                    onPress={savePictureNow}
                  />
                  <Tile glyph={<ShareIcon />} label="Share" onPress={() => void share()} />
                </>
              )}
              <Tile
                ref={keep}
                glyph={<ScissorsIcon size={GLYPHS.size} />}
                label="Keep cutting"
                primary={empty}
                row={empty}
                onPress={keepCutting}
              />
              {fromShelf && (
                <>
                  <Tile glyph={<DeleteIcon />} label={SHELF.remove} onPress={() => void remove()} />
                  <Tile glyph={<BackIcon />} label={SHELF.back} row onPress={closeFlake} />
                </>
              )}
              {!empty && !fromShelf && (
                <Tile glyph={<SheetIcon />} label="New snowflake" onPress={newSnowflake} />
              )}
            </div>
          )}
          {!empty && !shared && !fromShelf && (
            <details
              className="card-more"
              open={playing}
              onToggle={(event) => togglePlay(event.currentTarget)}
            >
              <summary>{PLAY.title}</summary>
              <div className="card-play">
                <div className="card-dial" role="group" aria-label={DIAL.label}>
                  <span className="card-dial-label" aria-hidden="true">
                    {DIAL.label}
                  </span>
                  {OFFERED_ORDERS.map((n) => (
                    <PointsTile
                      key={n}
                      n={n}
                      shape={shape}
                      size={POINTS_TILE.bare}
                      pressed={n === doc.n}
                      disabled={orders?.[n] === null}
                      fan={false}
                      onPress={() => dial(n)}
                    />
                  ))}
                  <button
                    type="button"
                    ref={keepOrder}
                    className="card-button card-keep"
                    aria-disabled={!dialled || onShelf}
                    onClick={keepThisOne}
                  >
                    {DIAL.keep}
                  </button>
                </div>
                {late && playing && <late.TryBorder say={(text) => setMessage({ text })} />}
                <Row
                  glyph={<TwinIcon />}
                  label={TWIN_LABEL}
                  line={PLAY.twin}
                  checked={twin}
                  onPress={() => setTwin(!twin)}
                />
                <div className="card-keepsakes">
                  {late && playing && <late.InitialsField />}
                  <Row
                    glyph={<WallpaperIcon />}
                    label={PICTURE.wallpaperLabel}
                    line={PLAY.wallpaper}
                    onPress={() => void save('wallpaper')}
                  />
                  <Row
                    glyph={<PrinterIcon />}
                    label={PRINT.label}
                    line={PLAY.print}
                    onPress={() => void printTemplate()}
                  />
                  <Row
                    glyph={<OutlineIcon />}
                    label={DRAWING_LABEL}
                    line={PLAY.drawing}
                    onPress={() => saveDrawing(history.plan, currentPaper(history), title.name)}
                  />
                </div>
              </div>
            </details>
          )}
        </div>
      </section>
      {late && open && !empty && !shared && (
        <late.PrintTemplate history={history} name={title.name} label={title.label} />
      )}
      <p className="share-message" role="status" data-shown={said !== null}>
        {said}
      </p>
      <button
        ref={reopen}
        type="button"
        className="card-reopen"
        data-open={open && hidden}
        data-dragging={liftY !== null}
        style={liftY !== null ? { transform: `translateY(${-liftY}px)` } : undefined}
        inert={!(open && hidden)}
        aria-label="Show card"
        onClick={show}
      >
        <span className="card-handle-bar" />
      </button>
    </>
  );
}
