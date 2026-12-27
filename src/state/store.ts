// The one store. It holds what the interface and the stage both read: the mode,
// the tool, the cutting history and the view. It holds no three.js object and knows
// nothing of the stage: the interface's conductor shows the store's paper there and plays
// each mode. `connectAutosave` opens a shared link if the address carries one, restores the
// saved work and saves the working document 300 ms after a change. Work of an earlier visit that
// could not be read is never saved over: see `connectAutosave`. With the page open in several tabs
// one of them saves the work (`paperLock.ts`), and what is cut in the others is kept folded among
// the saved ones (`setAside`). A flake opened from a link
// is shown but never saved: the visitor's own work stays where it was until Make your own. Its link
// stays in the address for as long, so loading the page again shows it again (`openedLink`).
// Every flake of the visitor's own that has been unfolded is on the shelf (`keepOnShelf`), with
// the number it was given then and keeps (`countOf` says it before the save has landed); when the
// first of a visit is saved, the browser is asked to keep what is saved (`protect` in `db.ts`). One
// opened from the shelf is shown in the same way as a shared one, the visitor's work held aside:
// Keep cutting makes it the work (the work it displaces can be brought back), anything else
// brings the work back untouched.
// A paper with cuts that leaves the table for another without having been unfolded is put on the
// shelf too, marked `folded` (`shelve`), so the offer to bring it back can run out, or the page
// close, without losing it. Such a record is never shown open: `openFlake` puts it back on the
// table to be cut, and it leaves the shelf whenever its paper is on the table again. Storage lets
// go of the record only as it saves that paper as the work; until then it is held in `takenUp`.
// The points dial shows the visitor's open flake at another fold order. That order is a view: it
// is held in `variant`, never in `history`, so nothing dialed is saved or cut, until Save this
// one: that puts it on the shelf beside the others (`keepBeside`), where it takes no entry's
// place, and makes it the paper (`keepAsPaper`), so Keep cutting folds the flake that is shown.
// The paper it displaces was unfolded, so it is saved already, and can be brought back as after a
// new sheet.
// The twin (`twin`) is a view too: one flag for the open flake, off again whenever a flake opens
// or is left, so nothing saved, kept or shared carries it.
// So is the step on show (`step`): the open flake as it was after one of the visitor's earlier
// cuts, read from the papers the history already holds. It is cleared with the dial's order.
// What the open flake is, is asked in two ways, and each has one selector. `selectNamed` is the
// flake the card names, links, saves and copies into the snow: the order on show, always
// finished. `selectShownPaper` is the paper the stage draws: that flake, an earlier step of it, or
// the work wearing a decoration that is only being tried (`tried`). Such a decoration is a cut
// worked out on the work and held beside it, and only one view shows at a time: trying one ends
// the dial's order and the step, and either of those ends it. Keep it (`keepTried`) makes it the
// work: the same flake cut further, with its number, when it is of this visit, else a new one.
// `showFinished` puts the stage back on the first, before anything takes its picture.

import { create } from 'zustand';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import {
  commit,
  currentPaper,
  hasUserCuts,
  hasWork,
  newHistory,
  redo,
  redoSteps,
  tryCut,
  undo,
  undoSteps,
  type History,
  type TriedCut,
} from '../core/history.ts';
import { DECOR_STYLE, type DecorStyle, type Place } from '../core/decor.ts';
import { DECOR_SET, type DecorSetId } from '../core/decorSets.ts';
import { documentId, nameOf } from '../core/naming.ts';
import type { Region } from '../core/paper.ts';
import { PATTERN, type Motif } from '../core/patterns.ts';
import { startingShape, userCuts, type StartingShape } from '../core/shapes.ts';
import type { StampId } from '../core/stamps.ts';
import type { StrokeMode } from '../core/stroke.ts';
import { OFFERED_ORDERS, type SymmetryOrder } from '../core/symmetry.ts';
import {
  AUTOSAVE_MS,
  COPY_AWAY,
  DEFAULT_SCISSORS_MODE,
  INTRO_SEEN_KEY,
  UNFOLDED_KEY,
  LINK_KEY,
  NOTE_NOW_CHARS,
  OPEN_REPLAY,
  SAVE_AGAIN_MS,
  SCISSORS_MODE_KEY,
  START_WAIT_MS,
} from './constants.ts';
import type { OpenedCopy } from './copyFile.ts';
import type { NotStored } from './copyJob.ts';
import {
  holdPicture,
  loadFlakes,
  loadHighest,
  loadWork,
  mergeCopy,
  numberFlakes,
  protect,
  removeIfWork,
  sameWork,
  saveWork,
  setWorkAside,
  type DrawnPicture,
  type Removed,
  type SavedWork,
  type ShelfFlake,
  type Unreadable,
  type WorkRecord,
} from './db.ts';
import { atOrder } from './dial.ts';
import {
  askOthers,
  isMarked,
  isWhole,
  keepAside,
  keepFlake,
  listen,
  mark,
  readShelf,
  removeFlake,
  removeFolded,
  restoreFlake,
  savePictures,
  stopListening,
  takeOutcome,
  tell,
} from './dropped.ts';
import { keepWatch } from './keeping.ts';
import { paperLock } from './paperLock.ts';
import { historyInSlices, linkAway, refusalAway } from './replay.ts';
import {
  carriesOn,
  contains,
  givesBack,
  goesOver,
  holds,
  ordinalOf,
  putAway,
  sameFlake,
  takenBack,
  type Merging,
} from './shelf.ts';
import {
  forgetFound,
  forgetNewSheet,
  forgetNote,
  leaveNote,
  leaveShown,
  noteKey,
  placeOf,
  readNotes,
  readShown,
  wantsNewSheet,
  type Found,
} from './unsaved.ts';

/** `opening`: a shared link or a shelf flake is being read; nothing can be cut until it shows or fails. */
export type Mode = 'opening' | 'cutting' | 'revealing' | 'present' | 'folding';
/** Where the document on show came from: the visitor's own work, a shared link, or the shelf. */
export type Origin = 'work' | 'shared' | 'shelf';
/**
 * Why a flake did not open: a shared link malformed, too heavy to replay in time, or made by a
 * newer release (the app opened normally instead); or a shelf flake that could not be replayed.
 */
export type LinkProblem = 'bad' | 'heavy' | 'newer' | 'shelf' | 'work';

/**
 * What there is to say about saving: `paper`, that what the visitor made is not being kept anywhere;
 * `flake`, that the open flake could not be put with the saved ones; `again`, that everything is
 * kept once more. `seen` once it has been on screen.
 */
export interface SaveNews {
  what: 'paper' | 'flake' | 'again';
  seen: boolean;
}

/** The encoded document in the page's address (`#f=…`), or null when there is none. */
function linkText(): string | null {
  try {
    const { hash } = window.location;
    return hash.startsWith(LINK_KEY) ? hash.slice(LINK_KEY.length) : null;
  } catch {
    return null;
  }
}

/**
 * The link whose flake this page is opening or has on show; null once it did not open, or the
 * visitor has left it. It is in the address for just as long.
 */
let openedLink: string | null = null;

/**
 * Takes the shared document `text` out of the address, so a reload opens the visitor's own work.
 * Another link that has been put there meanwhile stays: it is about to be opened.
 */
function clearLink(text: string | null): void {
  if (text === openedLink) openedLink = null;
  if (text === null || linkText() !== text) return;
  try {
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, '', pathname + search);
  } catch {
    // An address that cannot be changed only means a reload opens the link again.
  }
}

export type ToolId = 'scissors' | 'stamp' | 'pattern' | 'decor';

/** A shelf of the Decorate tool: what kind of decoration a style is. */
export type DecorShelf = (typeof DECOR_STYLE)[DecorStyle]['shelf'];

/** One value a shelf: a slider's last place there, none until it has been moved. */
export type ByShelf = Readonly<Record<DecorShelf, number | null>>;

const NO_SHELF_VALUES: ByShelf = { edges: null, borders: null, fills: null };

/** The scissors mode kept from an earlier visit; storage that fails or holds nonsense gives the default. */
function loadScissorsMode(): StrokeMode {
  try {
    const kept = localStorage.getItem(SCISSORS_MODE_KEY);
    return kept === 'exact' || kept === 'smooth' ? kept : DEFAULT_SCISSORS_MODE;
  } catch {
    return DEFAULT_SCISSORS_MODE;
  }
}

/** The order the first sheet is folded to. */
export const DEFAULT_ORDER: SymmetryOrder = 6;

/** The sheet a page opens with, and Make your own ends on where nothing was saved: nobody chose it. */
export const BLANK: History = newHistory(DEFAULT_ORDER);

/**
 * The work that "Start a new one", Keep cutting on a shelf flake, or an order kept from the dial
 * replaced; kept so the toast's Undo, or the Undo button and its keys, can bring it back. `late` is
 * saved work that was read only after the paper on the table had been cut: only the toast brings that
 * back, since the Undo button is for the visitor's own last cut.
 */
export interface Discarded {
  by: 'new' | 'shelf' | 'kept' | 'late';
  before: History;
  /** The history it was replaced with; Undo applies only while this is still current. */
  after: History;
  /** What was still on offer when `before` was replaced in its turn; on offer again once it is back. */
  earlier: Discarded | null;
  /**
   * The folded record `after` was taken from, when it came from the shelf: put back as it was if
   * that paper leaves the table again unchanged.
   */
  from?: ShelfFlake;
}

export interface AppState {
  mode: Mode;
  tool: ToolId;
  /** How the scissors read a stroke: Smooth fits a clean line, Exact keeps the path as drawn. */
  scissorsMode: StrokeMode;
  /** True once any cut has been made, now or on an earlier visit: the first-visit labels fade. */
  introSeen: boolean;
  /**
   * The tools carry their names on a phone, until the visitor's first unfold, now or on an earlier
   * visit. They go while the controls are away for it, so nothing is seen to jump.
   */
  toolNames: boolean;
  /** The stamp that is armed: tapping the paper places it. */
  stampId: StampId;
  /** The pattern options: motif, density 0 to 1, patch shape and the lattice angle in degrees. */
  patternMotif: Motif;
  patternDensity: number;
  patternShape: 'circle' | 'square';
  patternAngle: number;
  /** The decoration style that is armed: the one last chosen, none before the first. */
  decorStyle: DecorStyle | null;
  /** The set of decorations that is armed; never one together with a style. */
  decorSet: DecorSetId | null;
  /** A set's Amount, 0 to 1, as last set. */
  decorSetAmount: number;
  /** The shelf whose tiles show. */
  decorShelf: DecorShelf;
  /** True while a decoration is shown on the sheet, to keep or to drop. */
  decorPending: boolean;
  /** Amount, 0 to 1, as last set on each shelf; none means each style's usual amount. */
  decorAmount: ByShelf;
  /** Depth in steps of the document's length grid, as last set on each shelf; none means each style's usual depth. */
  decorDepth: ByShelf;
  /**
   * The depth of the pending decoration where it is not the shelf's own: a border that was moved
   * in past one already on the sheet. In steps of the document's length grid; null otherwise.
   */
  decorDepthNow: number | null;
  /** Where borders go, as last chosen on the switch. The other shelves have one place each. */
  decorWhere: Place;
  /** Where the pending border goes, for the switch to show; null while there is nothing to choose. */
  decorWhereNow: Place | null;
  /** True while a drag on the paper keeps the pending decoration to where it passes. */
  decorBrush: boolean;
  /** Confirms what a tool still holds pending; called before the flake unfolds. */
  settle: () => void;
  /** Makes one random cut (Surprise); does nothing until the interface has set it. */
  surprise: () => void;
  /**
   * The history Surprise last found nothing more to cut on. While it is still the current one,
   * a tap asks nothing and cuts nothing: the chooser draws sizes and turns at random, so asking
   * again might find a cut, and the sheet was called ready. Any change to the sheet (a cut by
   * hand, Undo, Redo, another sheet) is another history, and Surprise looks again.
   */
  surpriseHeld: History | null;
  /** The sheet (its uncut paper) whose "ready" line has been said: it is said once a sheet. */
  surpriseSaid: Region | null;
  /** Surprise taps that cut nothing, counted; the button shakes at each. */
  surpriseMisses: number;
  history: History;
  /**
   * The open flake at another fold order, while the points dial shows one; null when the flake
   * shows as it was cut. A view only: it is never saved or cut unless it is kept (`keepAsPaper`).
   * Present only in `present` with origin `work`.
   */
  variant: History | null;
  /**
   * How many of the visitor's own cuts the open flake is shown with, while an earlier moment of
   * it is looked at; null when it shows finished. A view only, as `variant` is: never saved, cut
   * or shared, present only in `present` with origin `work`, and null again once the flake is left
   * or another order is dialed.
   */
  step: number | null;
  /**
   * The open flake wearing a decoration that is only being tried: the cut, worked out on
   * `history`; null when none is. A view only, as `variant` is, until `keepTried`.
   */
  tried: TriedCut | null;
  /** What the dial has worked out for the open flake. */
  orders: Orders | null;
  /**
   * Whether the open flake shows its twin. A view only, as `variant` is: true only in `present`
   * with origin `work`, and false again once that flake is left.
   */
  twin: boolean;
  /** Where `history` came from; autosave keeps only the visitor's own work. */
  origin: Origin;
  /** The visitor's own work, held while a shared or shelf flake is on show. */
  own: History | null;
  /** The shelf flake on show, until it has folded back. */
  opened: ShelfFlake | null;
  /** True once Keep cutting was chosen on a shelf flake: it becomes the work as it folds back. */
  keepOpened: boolean;
  /** The shelf, newest first, as last read; null when this browser keeps nothing. */
  shelf: ShelfFlake[] | null;
  /**
   * Folded records whose paper is on the table, or was when it was last cut, and which storage may
   * still hold: the next save of the work takes them away (`saveWork`). `shelf` leaves them out.
   */
  takenUp: readonly ShelfFlake[];
  /**
   * The highest number given to a flake so far, as last read: the next flake unfolded for the
   * first time is given the one after it. A deleted flake's number is not given again.
   */
  highest: number;
  /** The flake, or folded paper, just deleted from the shelf, while its toast offers Undo. */
  deleted: ShelfFlake | null;
  /** Set when a flake could not be opened; the interface says so and clears it. */
  linkProblem: LinkProblem | null;
  /** Set once a visit when another tab turns out to save the paper; the interface says so and clears it. */
  otherTab: boolean;
  /** What is to be said about saving, until it has been; the interface says it and clears it. */
  saveNews: SaveNews | null;
  /** True from the visitor being told that what they make is not kept until it is again. */
  notKept: boolean;
  /** True while the menu lies over the page: what is said on the page behind it reaches nobody. */
  menuOpen: boolean;
  /** The id of the flake last unfolded that storage would not take; null once it has. */
  refusedFlake: string | null;
  discarded: Discarded | null;
  /**
   * The starting shape last picked for new sheets, and the sheet (its uncut paper) on the table
   * then. Read it through `selectNextShape`.
   */
  shapeChoice: { shape: StartingShape; over: Region } | null;
  /** True while Undo or Redo is held and repeats: each step shows its pieces only briefly. */
  stepping: boolean;
  /** True once a flake has been unfolded in this session; the next reveal is the quicker one. */
  revealedThisSession: boolean;
  /** True once the saved work has been looked for, so nothing is saved over it too early. */
  restored: boolean;
  /**
   * False while the page has just opened and the saved work may still take the table: the sheet can
   * then not be cut, replaced or unfolded. True again when `restored` is, or after `START_WAIT_MS`.
   */
  ready: boolean;
  /** How often saved work has come to the page: a stroke begun before is not for that paper. */
  arrivals: number;
  /**
   * Adds a cut. `tried`, when given and tried on the history as it is now, is committed as it
   * is, so the cut is not worked out again.
   */
  commitCut: (source: CutSource, tried?: TriedCut) => void;
  /** Adds what was tried on the history as it is now, as it is: a set of decorations, one step. */
  commitTried: (tried: TriedCut) => void;
  undo: () => void;
  redo: () => void;
  setStepping: (on: boolean) => void;
  /** Replaces the last cut with the same source keeping the other piece (`keep: 1`). */
  keepOther: () => void;
  /** The Unfold button: from cutting, starts the reveal. */
  unfold: () => void;
  /** Keep cutting: from the open flake, folds it back to the cutting view. */
  keepCutting: () => void;
  /**
   * Works out the open flake's other fold orders ahead of the dial, one after another. Only for
   * the visitor's own open flake with cuts.
   */
  prepareOrders: () => Promise<void>;
  /**
   * The points dial: shows the visitor's open flake at order `n` (its own order shows it as it
   * was cut). Changes nothing that is saved. An order that cannot be offered is not shown, and
   * the answer is then false, unless another was asked for or the flake was left meanwhile.
   */
  showOrder: (n: SymmetryOrder) => Promise<boolean>;
  /** Shows or hides the open flake's twin (the visitor's own open flake only). */
  setTwin: (on: boolean) => void;
  /**
   * Shows the visitor's open flake as it was after `cuts` of their own cuts; null, or the count of
   * all of them, shows it finished. Changes nothing that is saved.
   */
  showStep: (cuts: number | null) => void;
  /**
   * Shows the visitor's open flake with one more cut, a decoration to try, in place of any other
   * view of it; null shows it without. A set of decorations is handed in already tried on the work.
   * Changes nothing that is saved. False when the cut takes nothing from this flake: what was on
   * show stays.
   */
  tryOn: (cut: CutSource | TriedCut | null) => boolean;
  /**
   * Keep it: the decoration being tried becomes one more cut of the work, which Undo takes off
   * again. The flake stays open. One of this visit is the same flake: its record on the shelf
   * makes way for it and it keeps that record's number and date. One of an earlier visit stays on
   * the shelf, and the flake with the decoration is added with the next number.
   */
  keepTried: () => void;
  /**
   * Shows the open flake finished: ends whatever view shows less or more than the flake that is
   * named. A picture of the flake is taken straight after this.
   */
  showFinished: () => void;
  /** New snowflake: from the open flake, an uncut sheet that folds up to be cut. */
  newSnowflake: () => void;
  /**
   * The fold-back has ended (the conductor calls it): goes to cutting. After a shared or shelf
   * flake, what is cut next takes its place in the same update, so `cutting` always means the
   * visitor's own work.
   */
  foldedBack: () => void;
  /**
   * Make your own: from a shared flake, folds it back and brings the visitor's own work (or an
   * uncut sheet) to be cut. Waits for nothing: does nothing until the sheet is `ready`.
   */
  makeYourOwn: () => void;
  /** Reads the shelf and the highest number given again (another tab may have changed them). */
  refreshShelf: () => Promise<void>;
  /**
   * Keeps an unfolded flake on the shelf, once per document. One that carries on, with more cuts,
   * from a flake first unfolded in this session takes its place. One that is there already only
   * gains the picture it lacks. False when storage refused.
   */
  keepOnShelf: (doc: FlakeDocument, thumb: ArrayBuffer | null) => Promise<boolean>;
  /**
   * Notes whether the flake `id` was put with the saved ones. That one was not is said once a visit,
   * and not to a visitor who has been told already that nothing is kept.
   */
  noteFlake: (id: string, kept: boolean) => void;
  /**
   * Keeps a flake on the shelf beside the others, once per document: it takes no entry's place,
   * and no later flake takes its own. For an order kept from the dial: it is given no number, and
   * is marked with `variantOf`, the number of the open flake it is an order of (read now when
   * not given: `selectKeptMark`). False when storage refused, or this browser keeps nothing.
   */
  keepBeside: (
    doc: FlakeDocument,
    thumb: ArrayBuffer | null,
    variantOf?: number | null,
  ) => Promise<boolean>;
  /**
   * Save this one, once its save has been started: the order the dial shows becomes the paper,
   * so Keep cutting folds the flake that is shown. The paper it takes the place of can be brought
   * back as after a new sheet. It waits for no save and needs none: the order is in the work.
   */
  keepAsPaper: () => void;
  /**
   * Shows a shelf flake open at once, holding the visitor's own work aside. A paper that was put
   * away folded is never shown open: it takes the place of the paper on the table, to be cut, and
   * that paper can be brought back as after a new sheet.
   */
  openFlake: (id: string) => Promise<void>;
  /** Back to your paper: folds the shelf flake back and brings the visitor's own work. */
  closeFlake: () => void;
  /**
   * Deletes the shelf flake on show and goes back to the visitor's own work; it can be brought
   * back while the toast shows. False when storage refused, and nothing has changed.
   */
  deleteFlake: () => Promise<boolean>;
  /**
   * Deletes a paper that was put away folded, from among the saved ones; it can be brought back
   * while the toast shows, as a flake can, when a folded paper was really taken away. False when
   * storage refused, and nothing has changed. The paper on the table is left alone.
   */
  deleteFolded: (id: string) => Promise<boolean>;
  /** Gives saved ones the pictures they lack; one that has gone or was unfolded gets none. */
  savePictures: (pictures: readonly DrawnPicture[]) => Promise<void>;
  /**
   * Merges a copy of everything saved into what is here (`mergeCopy` in `db.ts`) and reads the saved
   * ones again. The paper on the table is left alone. Null when storage refused, and nothing has changed.
   */
  mergeCopy: (copy: OpenedCopy) => Promise<Merging | null>;
  /**
   * The same with a merge that runs elsewhere (`copyAway.ts`): `merge` is given the snowflake that can
   * still be brought back, and answers null when nothing has changed.
   */
  mergeWith: <T extends Pick<Merging, 'came'>>(
    merge: (deleted: ShelfFlake | null) => Promise<T | null>,
  ) => Promise<T | null>;
  /**
   * What became of the saved ones as a merge was refused: read back and the `same`, dropped by the
   * browser and put `back`, or perhaps `lost`.
   */
  afterRefusal: 'same' | 'back' | 'lost';
  /** Has what waits to be stored stored, and answers with what storage may not have all the same. */
  notStored: () => Promise<NotStored>;
  /** Puts the deleted flake, or folded paper, back on the shelf as it was. */
  undoDelete: () => Promise<void>;
  dismissDelete: () => void;
  clearLinkProblem: () => void;
  clearOtherTab: () => void;
  /** The news about saving is on screen. */
  sawSaveNews: () => void;
  clearSaveNews: () => void;
  setMenuOpen: (open: boolean) => void;
  /**
   * Replaces the document with a fresh sheet; work on the old one can be brought back. The order
   * and the starting shape are the old sheet's unless given. As for Unfold, what a tool still holds
   * is confirmed first, so it stays with the old sheet. Another start on a sheet that is still
   * untouched goes on offering the work the first one replaced.
   */
  startNew: (n?: SymmetryOrder, shape?: StartingShape) => void;
  /** Picks the shape new sheets start in; starts nothing. */
  setNextShape: (shape: StartingShape) => void;
  /**
   * Brings back the paper last replaced, if nothing has changed since. If that one had itself taken
   * the place of another, the other is then on offer again.
   */
  undoNew: () => void;
  /** Lets go of every replaced paper (the toast ran out). */
  dismissNew: () => void;
  setHistory: (history: History) => void;
  setTool: (tool: ToolId) => void;
  setStampId: (id: StampId) => void;
  /** Arms a set of decorations, in place of a style. */
  setDecorSet: (set: DecorSetId) => void;
  /** Arms a style and shows its shelf. */
  setDecorStyle: (style: DecorStyle) => void;
  setDecorShelf: (shelf: DecorShelf) => void;
  setDecorPending: (pending: boolean) => void;
  /** Sets a slider's value for the armed style's shelf, or Amount for the armed set. */
  setDecorValue: (slider: 'amount' | 'depth', value: number) => void;
  setDecorDepthNow: (steps: number | null) => void;
  setDecorWhere: (where: Place) => void;
  setDecorWhereNow: (where: Place | null) => void;
  setDecorBrush: (on: boolean) => void;
  setSettle: (settle: () => void) => void;
  setSurprise: (surprise: () => void) => void;
  /**
   * A Surprise tap cut nothing. `ready` when the chooser found nothing more to cut: the answer
   * is then kept for this history. True the first time a sheet is ready, when its line is said.
   */
  surpriseMissed: (ready: boolean) => boolean;
  setPattern: (
    options: Partial<
      Pick<AppState, 'patternMotif' | 'patternDensity' | 'patternShape' | 'patternAngle'>
    >,
  ) => void;
  /** Sets the scissors mode and keeps it for the next visit. */
  setScissorsMode: (mode: StrokeMode) => void;
  setMode: (mode: Mode) => void;
}

/**
 * The other fold orders of the flake `of`, as far as they have been worked out: its cuts replayed
 * at that order, or null for an order that cannot be offered for this flake.
 */
export interface Orders {
  of: History;
  made: Partial<Record<SymmetryOrder, History | null>>;
}

/**
 * The visitor's own flakes first unfolded since the page opened, by shelf id. An order kept from
 * the dial is never entered: the same order of the flake with one more cut would carry on from it.
 */
const session = new Map<string, FlakeDocument>();

/**
 * The orders made the paper since the page opened (`keepAsPaper`), by shelf id, each with the
 * number of the flake it is an order of. Its saved record says the same; this holds while the
 * write is on its way, and when storage refused it, so the card's number never changes under it.
 */
const keptFrom = new Map<string, number | null>();

/** True once the browser has been asked, since the page opened, to keep what is saved. */
let protectAsked = false;

/**
 * There is now a snowflake to lose: the browser is asked to keep what is saved, once a visit. Not
 * waited for, since a browser may put the question to the visitor.
 */
function askToProtect(): void {
  if (!protectAsked) void protect();
  protectAsked = true;
}

/** True once the visitor has been told that a flake could not be put with the saved ones. */
let flakeSaid = false;

/** Orders being worked out for the flake `of`; and the count of dial requests, the last one wins. */
let making: { of: History; by: Map<SymmetryOrder, Promise<History | null>> } | null = null;
let dialRequest = 0;

/** True when the dial may act: the visitor's own flake, open, with cuts of their own. */
const dialOpen = (s: AppState): boolean =>
  s.mode === 'present' && s.origin === 'work' && hasUserCuts(s.history);

/** The flake `source` at order `n`, worked out once and noted in `orders`; null when not offered. */
async function orderOf(source: History, n: SymmetryOrder): Promise<History | null> {
  if (making?.of !== source) making = { of: source, by: new Map() };
  const mine = making;
  let made = mine.by.get(n);
  if (!made) {
    made = atOrder(source, n);
    mine.by.set(n, made);
  }
  const result = await made;
  const state = useStore.getState();
  if (state.history === source) {
    const known = state.orders?.of === source ? state.orders.made : {};
    if (!(n in known))
      useStore.setState({ orders: { of: source, made: { ...known, [n]: result } } });
  }
  return result;
}

/**
 * Leaving the open flake ends its views: whatever the dial shows, any order still on its way,
 * an earlier step of the flake, a decoration being tried, and the twin.
 */
function dialOff(): Pick<AppState, 'variant' | 'twin' | 'step' | 'tried'> {
  dialRequest += 1;
  return { variant: null, twin: false, step: null, tried: null };
}

/**
 * The work is about to become `after`, the flake `before` with one more cut, while it is open. An
 * order kept from the dial stays an order of its flake, with that flake's number. Any other flake
 * follows the shelf's rule (`carriesOn`): one of this visit goes on, one of an earlier visit stays
 * as it is and `after` is a new flake beside it.
 */
function carryOver(before: FlakeDocument, after: FlakeDocument): void {
  const id = documentId(before);
  const record = useStore.getState().shelf?.find((flake) => flake.id === id && !flake.folded);
  if (keptFrom.has(id) || record?.variantOf !== undefined)
    keptFrom.set(documentId(after), keptFrom.get(id) ?? record?.variantOf ?? null);
}

export const useStore = create<AppState>()((set, get) => ({
  mode: linkText() === null ? 'cutting' : 'opening',
  tool: 'scissors',
  scissorsMode: loadScissorsMode(),
  introSeen: isMarked(INTRO_SEEN_KEY),
  toolNames: !isMarked(UNFOLDED_KEY),
  stampId: 'circle',
  patternMotif: 'dots',
  patternDensity: PATTERN.defaultDensity,
  patternShape: 'circle',
  patternAngle: 0,
  decorStyle: null,
  decorSet: null,
  decorSetAmount: DECOR_SET.usual,
  decorShelf: 'borders',
  decorPending: false,
  decorAmount: NO_SHELF_VALUES,
  decorDepth: NO_SHELF_VALUES,
  decorDepthNow: null,
  decorWhere: 'rim',
  decorWhereNow: null,
  decorBrush: false,
  settle: () => {},
  surprise: () => {},
  surpriseHeld: null,
  surpriseSaid: null,
  surpriseMisses: 0,
  history: BLANK,
  variant: null,
  step: null,
  tried: null,
  orders: null,
  twin: false,
  origin: 'work',
  own: null,
  opened: null,
  keepOpened: false,
  shelf: [],
  takenUp: [],
  highest: 0,
  afterRefusal: 'same',
  deleted: null,
  linkProblem: null,
  otherTab: false,
  saveNews: null,
  notKept: false,
  menuOpen: false,
  refusedFlake: null,
  discarded: null,
  shapeChoice: null,
  stepping: false,
  revealedThisSession: false,
  restored: false,
  ready: true,
  arrivals: 0,
  commitCut: (source, tried) => {
    if (get().mode !== 'cutting' || !get().ready) return;
    const h = get().history;
    get().commitTried(tried?.from === h ? tried : tryCut(h, source));
  },
  commitTried: (tried) => {
    const { mode, ready, history } = get();
    if (mode !== 'cutting' || !ready || tried.from !== history) return;
    set({ history: tried.history });
    if (!get().introSeen) {
      set({ introSeen: true });
      mark(INTRO_SEEN_KEY);
    }
  },
  unfold: () => {
    if (get().mode !== 'cutting' || !get().ready) return;
    settleWork();
    if (get().mode !== 'cutting') return;
    mark(UNFOLDED_KEY);
    set({
      mode: 'revealing',
      twin: false,
      revealedThisSession: true,
    });
    // Another tab may have given numbers since: the card says the one this flake will get.
    void loadHighest().then((highest) => {
      if (highest !== null && highest > get().highest) set({ highest });
    });
  },
  keepCutting: () => {
    if (get().mode === 'present' && get().ready)
      set({ ...dialOff(), mode: 'folding', keepOpened: get().origin === 'shelf' });
  },
  prepareOrders: async () => {
    const source = get().history;
    for (const n of OFFERED_ORDERS) {
      if (!dialOpen(get()) || get().history !== source) return;
      if (n !== source.doc.n) await orderOf(source, n);
    }
  },
  showOrder: async (n) => {
    if (!dialOpen(get())) return true;
    const source = get().history;
    dialRequest += 1;
    const mine = dialRequest;
    const made = n === source.doc.n ? null : await orderOf(source, n);
    if (mine !== dialRequest || !dialOpen(get()) || get().history !== source) return true;
    // Another order starts from its finished flake.
    if (n === source.doc.n) set({ variant: null, step: null, tried: null });
    else if (made) set({ variant: made, step: null, tried: null });
    else return false;
    return true;
  },
  setTwin: (on) => {
    if (dialOpen(get())) set({ twin: on });
  },
  showStep: (cuts) => {
    const state = get();
    if (!dialOpen(state)) return;
    const all = userCuts(selectNamed(state).doc);
    const step = cuts === null || !(cuts < all) ? null : Math.max(1, Math.round(cuts));
    if (step === state.step) return;
    set(step === null ? { step } : { step, tried: null });
  },
  tryOn: (cut) => {
    const state = get();
    if (!dialOpen(state)) return false;
    if (cut === null) {
      if (state.tried) set({ tried: null });
      return true;
    }
    const tried = 'history' in cut ? cut : tryCut(state.history, cut);
    if (!tried.changed || tried.from !== state.history) return false;
    // An order still on its way does not take its place.
    dialRequest += 1;
    set({ variant: null, step: null, tried });
    return true;
  },
  keepTried: () => {
    const { history: before, tried } = get();
    if (!dialOpen(get()) || tried?.from !== before) return;
    carryOver(before.doc, tried.history.doc);
    // The other orders were worked out for the flake without it.
    set({ history: tried.history, tried: null, orders: null });
  },
  showFinished: () => {
    if (get().step !== null || get().tried) set({ step: null, tried: null });
  },
  newSnowflake: () => {
    // A shared or shelf flake is not the visitor's work: their work is held aside meanwhile.
    if (get().mode !== 'present' || get().origin !== 'work') return;
    get().startNew();
    set({ mode: 'folding' });
  },
  foldedBack: () => {
    const state = get();
    if (state.mode !== 'folding') return;
    const next = state.origin === 'work' ? {} : afterFolding(state);
    set({
      ...next,
      ...(state.origin === 'shared' ? {} : { toolNames: false }),
      mode: 'cutting',
    });
    // Keep cutting made the shelf flake the work: the paper it displaced is put away.
    if (state.own && next.history === state.history)
      shelve(state.own, state.history, state.discarded);
  },
  makeYourOwn: () => {
    const { mode, origin, ready } = get();
    if (mode !== 'present' || origin !== 'shared' || !ready) return;
    // At once, so a reload while it folds back opens the visitor's own paper too.
    clearLink(openedLink);
    set({ mode: 'folding' });
  },
  refreshShelf: async () => {
    const { flakes: shelf, highest } = await readShelf();
    set({ shelf: shelf && notTakenUp(shelf), highest: highest ?? get().highest });
  },
  keepOnShelf: async (doc, thumb) => {
    const id = documentId(doc);
    // An order made the paper and unfolded again as it is: still an order, with no number.
    if (keptFrom.has(id)) return get().keepBeside(doc, thumb, keptFrom.get(id));
    const { name, number } = nameOf(doc);
    const replaces = carriesOn(doc, session);
    const flake = { id, doc, name, number, createdAt: Date.now(), thumb };
    const outcome = await keepFlake(flake, replaces);
    if (outcome === 'added') {
      if (replaces !== null) {
        session.delete(replaces);
        tell([replaces]);
      }
      session.set(id, doc);
      askToProtect();
    }
    await get().refreshShelf();
    return outcome !== null;
  },
  noteFlake: (id, kept) => {
    const { refusedFlake, saveNews, notKept } = get();
    if (kept) {
      if (refusedFlake === id) set({ refusedFlake: null });
      if (saveNews?.what === 'flake' && !saveNews.seen) set({ saveNews: null });
      return;
    }
    set({ refusedFlake: id });
    if (!flakeSaid && !saveNews && !notKept) set({ saveNews: { what: 'flake', seen: false } });
  },
  keepBeside: async (doc, thumb, variantOf = selectKeptMark(get())) => {
    const saved = await keepFlake(keptOrder(doc, thumb, variantOf), null);
    await get().refreshShelf();
    return saved !== null;
  },
  keepAsPaper: () => {
    const { history: before, variant: after, discarded: offer } = get();
    if (!dialOpen(get()) || !after) return;
    // Its save is on its way and may be refused: its flake's number is noted here, so the card's
    // number is the same before the write, after it, and without it.
    keptFrom.set(documentId(after.doc), selectKeptMark(get()));
    dialRequest += 1;
    set({
      history: after,
      variant: null,
      step: null,
      // They were worked out for the paper that leaves.
      orders: null,
      discarded: replacing('kept', before, after, offer),
    });
    // The paper that leaves was unfolded, so it is saved already and nothing is put away.
    shelve(before, after, offer);
  },
  openFlake: async (id) => {
    const flake = get().shelf?.find((f) => f.id === id);
    if (!flake || get().mode !== 'cutting' || get().origin !== 'work' || !get().restored) return;
    // As for Unfold: what a tool still holds is confirmed first, so it is kept with the work.
    settleWork();
    if (get().mode !== 'cutting') return;
    set({ mode: 'opening' });
    // Read while its record is there: another tab may delete that before this one does.
    const held = holdPicture(flake);
    let history: History | null = null;
    try {
      history = await historyInSlices(flake.doc, flake.redo ?? [], {
        sliceMs: OPEN_REPLAY.sliceMs,
        abandonMs: Infinity,
      });
    } catch {
      // A flake that cannot be replayed leaves the visitor where they were, with a message.
    }
    if (!history) {
      set({ mode: 'cutting', linkProblem: 'shelf' });
      return;
    }
    const from = await held;
    if (flake.folded) {
      const before = get().history;
      const offer = get().discarded;
      // Its own paper is on the table already: only the record is out of date.
      const after = sameFlake(before.doc, history.doc) ? before : history;
      set({
        mode: 'cutting',
        ...(after === before
          ? {}
          : {
              history: after,
              discarded: replacing('shelf', before, after, offer, from),
              revealedThisSession: false,
            }),
      });
      shelve(before, after, offer);
      return;
    }
    set({
      own: get().history,
      history,
      origin: 'shelf',
      opened: from,
      keepOpened: false,
      mode: 'present',
    });
  },
  closeFlake: () => {
    if (get().mode === 'present' && get().origin === 'shelf') set({ mode: 'folding' });
  },
  deleteFlake: async () => {
    const { opened } = get();
    if (!opened || get().mode !== 'present') return true;
    const held = await holdPicture(opened);
    const removed = await removeFlake(opened.id);
    if (!removed) return false;
    set({ deleted: asRemoved(held, removed) });
    get().closeFlake();
    await get().refreshShelf();
    return true;
  },
  deleteFolded: async (id) => {
    // The paper on the table is not one of the saved ones, though another tab may have saved it.
    if (get().origin === 'work' && documentId(get().history.doc) === id) return true;
    // After the writes under way, so the record read is the one storage holds.
    await shelved();
    const paper = get().shelf?.find((flake) => flake.id === id && flake.folded);
    if (!paper) return true;
    const held = await holdPicture(paper);
    const removed = await removeFolded(id);
    if (!removed) return false;
    await get().refreshShelf();
    // A paper unfolded meanwhile in another tab was not taken away: its flake is under this id,
    // and bringing the folded paper back would write over it.
    if (!get().shelf?.some((flake) => flake.id === id)) set({ deleted: asRemoved(held, removed) });
    return true;
  },
  savePictures: async (pictures) => {
    // After the writes under way, so a record that is on its way out is not drawn for.
    await shelved();
    const saved = new Set(await savePictures(pictures));
    const { shelf } = get();
    if (!shelf || saved.size === 0) return;
    const drawn = new Map(pictures.map((picture) => [picture.id, picture]));
    set({
      shelf: shelf.map((flake) => {
        const picture = saved.has(flake.id) && !flake.thumb && drawn.get(flake.id);
        if (!picture || picture.folded !== Boolean(flake.folded)) return flake;
        return { ...flake, thumb: picture.thumb };
      }),
    });
  },
  mergeCopy: (copy) => get().mergeWith((deleted) => mergeCopy(copy, deleted)),
  mergeWith: async (merge) => {
    // After the writes under way, so that what this page has put away is among what is here.
    await shelved();
    // Asked first: what comes in would hide that the browser has dropped the others.
    const whole = await isWhole();
    const { shelf: was } = get();
    takeOutcome();
    const merged = whole ? await merge(get().deleted) : null;
    if (merged && merged.came > 0) askToProtect();
    await shelved();
    await get().refreshShelf();
    if (!merged) {
      const { shelf } = get();
      const same =
        was !== null && was.every(({ id }) => shelf?.some((flake) => flake.id === id) ?? false);
      const table = await isTableStored();
      set({ afterRefusal: takeOutcome() ?? (same && shelf && table ? 'same' : 'lost') });
    }
    return merged;
  },
  notStored: async () => {
    const waited = new Promise<void>((resolve) => setTimeout(resolve, COPY_AWAY.saveMs));
    await Promise.race([saveNow().then(shelved), waited]);
    const { origin, history, own } = get();
    const paper = origin === 'work' ? history : own;
    const notes = readNotes([]);
    return {
      table: paper && { doc: paper.doc, redo: paper.redo },
      papers: notes.flatMap(({ table }) => (table ? [{ doc: table.doc, redo: table.redo }] : [])),
      flakes: [...unkept, ...notes.flatMap(({ aside }) => aside)].map((flake) => ({
        ...flake,
        thumb: null,
      })),
    };
  },
  undoDelete: async () => {
    const { deleted } = get();
    if (!deleted) return;
    waitFor(deleted);
    // Storage that refuses leaves the toast up, so Undo can be pressed again. The record waits for
    // the next save, or the next visit, in any case.
    if (!(await restoreFlake(deleted))) {
      unkeptWatch.waiting();
      return;
    }
    unkept.delete(deleted);
    unkeptWatch.stored();
    if (get().deleted === deleted) set({ deleted: null });
    await get().refreshShelf();
    // Its paper may be on the table by now, brought back by the Undo of a new sheet.
    const { origin, history, own } = get();
    const paper = origin === 'work' ? history : own;
    if (paper && deleted.folded && documentId(paper.doc) === deleted.id) shelve(paper, paper, null);
  },
  dismissDelete: () => set({ deleted: null }),
  clearLinkProblem: () => set({ linkProblem: null }),
  clearOtherTab: () => set({ otherTab: false }),
  sawSaveNews: () => {
    const { saveNews } = get();
    if (!saveNews || saveNews.seen) return;
    if (saveNews.what === 'flake') flakeSaid = true;
    set({ saveNews: { ...saveNews, seen: true } });
  },
  clearSaveNews: () => set({ saveNews: null }),
  setMenuOpen: (menuOpen) => set({ menuOpen }),
  undo: () => {
    if (get().mode !== 'cutting') return;
    if (undoBringsBack(get())) get().undoNew();
    // A starting shape is the sheet, not a step: Undo stops when only the shape is left.
    else if (hasUserCuts(get().history)) set({ history: undo(get().history) });
  },
  redo: () => {
    if (get().mode === 'cutting') set({ history: redo(get().history) });
  },
  setStepping: (stepping) => set({ stepping }),
  keepOther: () => {
    // A starting shape is the sheet, not a cut with another piece to keep.
    if (get().mode !== 'cutting' || !hasUserCuts(get().history)) return;
    const h = get().history;
    const last = h.doc.cuts[h.doc.cuts.length - 1];
    // A pattern and a decoration cut holes, not pieces: there is no other piece to keep.
    if (!last || last.tool === 'pattern' || last.tool === 'decor') return;
    set({ history: commit(undo(h), { ...last, keep: 1 }) });
  },
  startNew: (n, shape) => {
    const { mode, origin, ready } = get();
    if ((mode !== 'cutting' && mode !== 'present') || origin !== 'work' || !ready) return;
    if (mode === 'cutting') settleWork();
    const before = get().history;
    const offer = get().discarded;
    const after = newHistory(n ?? before.doc.n, shape ?? startingShape(before.doc));
    set({
      ...dialOff(),
      history: after,
      discarded: replacing('new', before, after, offer),
      revealedThisSession: false,
    });
    shelve(before, after, offer);
  },
  setNextShape: (shape) => set({ shapeChoice: { shape, over: get().history.papers[0]! } }),
  undoNew: () => {
    const { discarded, history } = get();
    if (get().mode !== 'cutting' || !discarded || discarded.after !== history) return;
    set({ history: discarded.before, discarded: discarded.earlier });
    shelve(history, discarded.before, discarded);
  },
  dismissNew: () => set({ discarded: null }),
  setHistory: (history) => set({ history }),
  setTool: (tool) => set({ tool }),
  setStampId: (stampId) => set({ stampId }),
  setDecorSet: (decorSet) => set({ decorSet, decorStyle: null }),
  setDecorStyle: (decorStyle) =>
    set({ decorStyle, decorSet: null, decorShelf: DECOR_STYLE[decorStyle].shelf }),
  setDecorShelf: (decorShelf) => set({ decorShelf }),
  setDecorPending: (decorPending) => {
    if (get().decorPending !== decorPending) set({ decorPending });
  },
  setDecorDepthNow: (decorDepthNow) => {
    if (get().decorDepthNow !== decorDepthNow) set({ decorDepthNow });
  },
  setDecorWhere: (decorWhere) => set({ decorWhere }),
  setDecorWhereNow: (decorWhereNow) => {
    if (get().decorWhereNow !== decorWhereNow) set({ decorWhereNow });
  },
  setDecorBrush: (decorBrush) => {
    if (get().decorBrush !== decorBrush) set({ decorBrush });
  },
  setDecorValue: (slider, value) => {
    const { decorStyle, decorSet, decorAmount, decorDepth } = get();
    if (decorSet && slider === 'amount') set({ decorSetAmount: value });
    if (!decorStyle) return;
    const shelf = DECOR_STYLE[decorStyle].shelf;
    set(
      slider === 'amount'
        ? { decorAmount: { ...decorAmount, [shelf]: value } }
        : { decorDepth: { ...decorDepth, [shelf]: value }, decorDepthNow: null },
    );
  },
  setSettle: (settle) => set({ settle }),
  setSurprise: (surprise) => set({ surprise }),
  surpriseMissed: (ready) => {
    const { history, surpriseSaid, surpriseMisses } = get();
    const sheet = history.papers[0]!;
    const first = ready && surpriseSaid !== sheet;
    set({
      surpriseMisses: surpriseMisses + 1,
      ...(ready ? { surpriseHeld: history, surpriseSaid: sheet } : {}),
    });
    return first;
  },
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

/**
 * Confirms what a tool still holds pending, before the paper is unfolded, replaced or held aside.
 * A cut made by hand ends the offer to bring an older paper back; this one was not asked for, so
 * the offer the paper was making goes on, from the paper with that cut.
 */
function settleWork(): void {
  const { history, discarded, settle } = useStore.getState();
  settle();
  const settled = useStore.getState().history;
  if (settled !== history && discarded?.after === history) {
    // With the cut it is no longer the paper of the folded record it may have come from.
    const { by, before, earlier } = discarded;
    useStore.setState({ discarded: { by, before, after: settled, earlier } });
  }
}

/**
 * The writes begun for replaced papers, one after another, how many are still to be made, and the
 * shelf as it was read before the first of them.
 */
let shelving: Promise<void> = Promise.resolve();
let shelvingLeft = 0;
let shelfRead: ShelfFlake[] = [];

/**
 * Records on their way to the saved ones that storage has not taken yet: a page that goes away
 * meanwhile leaves them in its note (`unsaved.ts`). Each stays until a write of that very record has
 * been made, or the work is saved with it while its paper is on the table (`write`).
 */
const unkept = new Set<ShelfFlake>();

/** Puts a record in `unkept`. One of the same paper that has nothing more in it makes way. */
function waitFor(flake: ShelfFlake): void {
  for (const other of unkept)
    if (other.id === flake.id && !other.folded === !flake.folded && givesBack(flake, other))
      unkept.delete(other);
  unkept.add(flake);
}

/** The papers put away that storage has not taken, but for those that `paper` holds. */
const leftOut = (paper: WorkRecord): ShelfFlake[] =>
  [...unkept].filter((flake) => !flake.folded || !holds(paper, flake));

/** Told of each paper that is put in `unkept`, and of one that is out of it (`connectAutosave` sets it). */
let unkeptWatch = { waiting: () => {}, stored: () => {} };

/** This tab's name on the drafts it writes (`setAside`). */
const DRAFT = `${Date.now()}-${Math.random()}`;

/** True in the one tab that saves the work (`connectAutosave` sets it). */
let savesWork = (): boolean => true;

/** Saves a change that is still waiting, and resolves once it is saved (`connectAutosave` sets it). */
let saveNow = (): Promise<void> => Promise.resolve();

/** Whether the work this tab has saved is still stored (`connectAutosave` sets it). */
let isTableStored = (): Promise<boolean> => Promise.resolve(true);

/** Resolves once every write begun for a replaced paper has been made and the shelf read again. */
export const shelved = (): Promise<void> => shelving;

/** A record to bring back: as storage had it, which may be more than was shown, and its picture. */
const asRemoved = (held: ShelfFlake, { was }: Removed): ShelfFlake =>
  was ? { ...was, thumb: was.thumb instanceof ArrayBuffer ? was.thumb : held.thumb } : held;

/** `shelf` without the folded records whose paper is on the table. */
function notTakenUp(shelf: ShelfFlake[]): ShelfFlake[] {
  const { takenUp } = useStore.getState();
  return shelf.filter((flake) => !flake.folded || !takenUp.some(({ id }) => id === flake.id));
}

/** Storage no longer holds these folded records. One taken up again since is another entry. */
function letGo(gone: readonly ShelfFlake[]): void {
  const { takenUp } = useStore.getState();
  if (gone.length > 0)
    useStore.setState({ takenUp: takenUp.filter((flake) => !gone.includes(flake)) });
}

/**
 * `after` has just taken the place of `before` on the table; `offer` is what was on offer until
 * then. The paper that left is put away among the saved ones, folded, and the folded record of the
 * paper that came is taken up (`putAway` and `takenBack` in `shelf.ts` are the rule): it leaves
 * `shelf`, and storage once the work is saved. A record that was still waiting for that save as its
 * paper left is on the shelf again: storage has it. A paper that came from a folded record and
 * leaves unchanged gets that record back as it was. With `before` the same as `after`, only the
 * folded record of the paper that is there already is taken up.
 *
 * `shelf` changes at once, so the next replacement reads it right; the writes follow one after
 * another without being waited for, and the shelf is read again when the last is made, which
 * shows what storage really holds if it refused (`queueWrite`). Where the saved ones could not even
 * be read, nothing is written now: the paper waits in `unkept`, for this page's note and its next save.
 *
 * Storage is asked to keep the paper that left even when `shelf` has it already, since another tab
 * may have taken it away; where it is there still, nothing is written.
 */
function shelve(before: History, after: History, offer: Discarded | null): void {
  const { shelf, takenUp: waiting } = useStore.getState();
  const left = before === after ? null : putAway(before, [], Date.now());
  if (!shelf) {
    // The records of the paper that left are not the next one's to take away.
    if (before !== after) useStore.setState({ takenUp: [] });
    if (left) {
      waitFor(left);
      unkeptWatch.waiting();
    }
    return;
  }
  const made = shelf.some(({ id }) => id === left?.id) ? null : left;
  const was = offer?.after === before && offer.from?.id === made?.id ? offer.from : undefined;
  const record = made && (was ? { ...was, redo: before.redo } : made);
  const leaves = record ?? left;
  const stored = [...shelf, ...waiting.filter(({ id }) => !shelf.some((f) => f.id === id))];
  const back = takenBack(after, stored);
  if (!left && back === null && (before === after || waiting.length === 0)) return;
  // With the undone cuts that are on the table: any others its record has are not there to be lost.
  const taken = stored
    .filter(({ id }) => id === back)
    .map((flake) => ({ ...flake, redo: after.redo }));
  const others = before === after ? shelf : stored;
  const next = [...(record ? [record] : []), ...others.filter(({ id }) => id !== record?.id)]
    .filter(({ id }) => id !== back)
    .toSorted((a, b) => b.createdAt - a.createdAt);
  useStore.setState({ takenUp: before === after ? [...waiting, ...taken] : taken });
  if (leaves) {
    waitFor(leaves);
    unkeptWatch.waiting();
  }
  queueWrite(stored, next, async () => {
    if (leaves && (await keepFlake(leaves, null)) !== null) {
      unkept.delete(leaves);
      unkeptWatch.stored();
    }
    // Taken up from another tab's draft: from now on that tab may not write over it.
    for (const flake of taken) if (flake.draft !== undefined) await keepFlake(flake, null);
    // No save may follow for a paper that was there already: its record goes now if it is saved.
    // Only in the tab that saves the work: another could save over it and leave the paper nowhere.
    if (before === after && back !== null && savesWork() && (await removeIfWork(back))) {
      letGo(taken);
      tell(taken.map(({ id }) => id));
    }
  });
}

/**
 * Keeps the paper on the table of a tab that does not save the work, folded, as this tab's draft: in
 * place of the draft before it, and of the folded records it was cut from. Its record is held in
 * `takenUp` as theirs were: out of this tab's menu, back in it if the paper leaves the table, and
 * gone once this tab saves the paper as the work. `kept` is called once storage holds it, or at once
 * when there is nothing on it to keep; `refused` when storage would not take it.
 */
function setAside(paper: History, kept: () => void, refused: () => void): void {
  const { shelf, takenUp } = useStore.getState();
  const record = putAway(paper, [], Date.now());
  if (!record) kept();
  else if (!shelf) refused();
  if (!record || !shelf) return;
  const from = takenUp.filter(({ id }) => id !== record.id);
  if (from.length === takenUp.length) useStore.setState({ takenUp: [...takenUp, record] });
  queueWrite(shelf, shelf, async () => {
    if (!(await keepAside(record, from, DRAFT))) {
      refused();
      return;
    }
    letGo(from);
    tell(from.map(({ id }) => id));
    kept();
  });
}

/**
 * Shows the shelf as `next` at once and queues the write that makes it so behind the others.
 * After the last of them the shelf is read again; when it cannot be read, it is shown as it was
 * read before the first, so nothing that was not saved is shown as saved.
 */
function queueWrite(shelf: ShelfFlake[], next: ShelfFlake[], act: () => Promise<void>): void {
  if (shelvingLeft === 0) shelfRead = shelf;
  shelvingLeft += 1;
  useStore.setState({ shelf: next });
  shelving = shelving.then(act).then(async () => {
    shelvingLeft -= 1;
    if (shelvingLeft > 0) return;
    const { flakes: read } = await readShelf();
    if (shelvingLeft === 0) useStore.setState({ shelf: notTakenUp(read ?? shelfRead) });
  });
}

/**
 * What there is to bring back once `after` has taken the place of `before`. Work is never dropped:
 * it goes on top of whatever `before` had itself replaced and still offered; an untouched sheet
 * only hands that offer on.
 */
function replacing(
  by: Discarded['by'],
  before: History,
  after: History,
  discarded: Discarded | null,
  from?: ShelfFlake,
): Discarded | null {
  const earlier = discarded?.after === before ? discarded : null;
  const source = from ? { from } : {};
  if (hasWork(before)) return { by, before, after, earlier, ...source };
  return earlier && { by, before: earlier.before, after, earlier: earlier.earlier, ...source };
}

/**
 * Straight after a new sheet or a shelf flake has taken the paper's place, with nothing changed
 * since, Undo brings that paper back (the new sheet has no cut of the visitor's own to take off).
 */
const undoBringsBack = (s: AppState): boolean =>
  s.discarded?.after === s.history && s.discarded.by !== 'late';

/**
 * The open flake as it is named, linked, saved and copied into the snow: the dialed order if
 * there is one, else the work. Always the finished flake, whatever step of it is on show, and
 * never with a decoration that is only being tried.
 */
export const selectNamed = (s: AppState): History => s.variant ?? s.history;

/**
 * The paper the stage draws for the open flake: the named flake after `step` of the visitor's own
 * cuts, or finished, or the work wearing the decoration being tried. A starting shape is the
 * sheet, so it comes before the first of the steps.
 */
export const selectShownPaper = (s: AppState): Region => {
  if (s.tried) return currentPaper(s.tried.history);
  const shown = selectNamed(s);
  const all = shown.doc.cuts.length;
  const at = s.step === null ? all : Math.min(all, all - userCuts(shown.doc) + s.step);
  return shown.papers[at]!;
};

/**
 * How many steps Undo can take on this sheet: the visitor's own cuts, a set of decorations put on
 * with one press being one. A starting shape is not one of them, so Undo never turns a round or
 * pointed sheet plain. Bringing the old paper back is one
 * step, whatever that sheet holds.
 */
export const selectUndoSteps = (s: AppState): number =>
  undoBringsBack(s) ? 1 : undoSteps(s.history);
export const selectRedoSteps = (s: AppState): number => redoSteps(s.history);

/**
 * The shape the next sheet starts in: the one picked while this sheet was on the table; failing
 * that the sheet's own, when it started round or pointed; else the last one picked.
 */
export const selectNextShape = (s: AppState): StartingShape => {
  const own = startingShape(s.history.doc);
  const picked = s.shapeChoice;
  return picked && (own === 'plain' || picked.over === s.history.papers[0]) ? picked.shape : own;
};

/**
 * Which of the visitor's snowflakes `doc` is, or will be once it has been unfolded and kept: the
 * same number before and after. `highest` is the highest number given so far. Null when there is
 * none to show (an order kept from the dial whose own flake is not known).
 */
export const countOf = (
  doc: FlakeDocument,
  shelf: readonly ShelfFlake[],
  highest: number,
): number | null => {
  const id = documentId(doc);
  // An order made the paper whose record is not there (yet): the number of its flake.
  const from = keptFrom.get(id);
  if (from !== undefined && !shelf.some((flake) => flake.id === id && !flake.folded)) return from;
  return ordinalOf(doc, shelf, carriesOn(doc, session), highest);
};

/** When `doc` was first unfolded: its record's date, or that of the flake it carries on from. */
export const madeAt = (doc: FlakeDocument, shelf: readonly ShelfFlake[]): number | undefined => {
  const at = (id: string | null) => shelf.find((flake) => flake.id === id)?.createdAt;
  return at(documentId(doc)) ?? at(carriesOn(doc, session));
};

/**
 * The number an order kept from the dial now would be marked with: that of the open flake it is an
 * order of, which may not be saved yet (it is the number that flake gets). Null when the dial is
 * not open or this browser keeps nothing.
 */
export const selectKeptMark = (s: AppState): number | null =>
  dialOpen(s) && s.shelf ? countOf(s.history.doc, s.shelf, s.highest) : null;

/** The record of an order kept from the dial: no number of its own, marked with its flake's. */
function keptOrder(
  doc: FlakeDocument,
  thumb: ArrayBuffer | null,
  variantOf: number | null,
): ShelfFlake {
  const { name, number } = nameOf(doc);
  return { id: documentId(doc), doc, name, number, createdAt: Date.now(), thumb, variantOf };
}

/**
 * The first reading of the shelf, at the start: flakes saved before numbers were kept are given
 * theirs, once, and then the shelf is read.
 */
export async function openShelf(): Promise<void> {
  await numberFlakes();
  await useStore.getState().refreshShelf();
  const { shelf, highest } = useStore.getState();
  if (shelf?.length === 0 && highest === 0) askOthers();
}

/** True on a first visit until the first cut: nothing has been cut on this device yet. */
export const selectIntro = (s: AppState): boolean => !s.introSeen && !hasUserCuts(s.history);

/** True while the sheet, as it is now, has nothing more for Surprise to cut (see `surpriseHeld`). */
export const selectSurpriseReady = (s: AppState): boolean => s.surpriseHeld === s.history;

/**
 * The saved work, replayed: `loadWork`'s answer with the history in place of the record. Work that
 * passes its check and throws while it is replayed is `unreadable` too. A page that has gone away
 * meanwhile gets `failed`, which allows nothing to be written.
 */
type OwnWork = { is: 'work'; history: History } | { is: 'none' } | { is: 'failed' } | Unreadable;

async function replayed(saved: SavedWork, live: () => boolean): Promise<OwnWork> {
  if (saved.is !== 'work') return saved;
  const { record } = saved;
  try {
    // The visitor's own work is never given up, however long it takes.
    const history = await historyInSlices(record.doc, record.redo, {
      sliceMs: OPEN_REPLAY.sliceMs,
      abandonMs: Infinity,
      live,
    });
    return history ? { is: 'work', history } : { is: 'failed' };
  } catch {
    return { is: 'unreadable', record };
  }
}

/**
 * Puts saved work that was read only after another paper had been cut among the saved ones, folded,
 * by the rule for a paper that is replaced (`putAway`). True once storage holds it, or when there
 * is nothing in it to keep.
 */
async function keepFound(found: WorkRecord): Promise<boolean> {
  const record = putAway(found, [], Date.now());
  if (!record) return true;
  await shelved();
  if ((await keepFlake(record, null)) === null) return false;
  await shelved();
  await useStore.getState().refreshShelf();
  return true;
}

/**
 * True when the saved ones hold a paper with its undone cuts, or one it was cut further into (`holds`);
 * a tab's draft may go again.
 */
async function isKept(paper: WorkRecord | ShelfFlake): Promise<boolean> {
  const there = await loadFlakes();
  return there?.some((flake) => flake.draft === undefined && holds(flake, paper)) ?? false;
}
/** Puts the paper of a note among the saved ones, unless one there holds it. False when refused. */
async function keepNoted({ table, tab, at }: Found): Promise<boolean> {
  const record = table && putAway(table, [], at);
  if (!record) return true;
  if (await isKept(record)) return true;
  const there = await loadFlakes();
  // Only that page's own draft makes way: another tab may have put the others away since.
  const drafts = there?.filter((flake) => flake.draft === tab) ?? [];
  return keepAside(
    record,
    drafts.filter(({ id }) => table.from.includes(id)),
    tab,
  );
}

/**
 * The paper of a note goes over the saved work it names. But that page may not have gone: it may
 * have put the work away, brought it back with Undo and saved it once more, and then this is the
 * only place it is in. So it is put among the saved ones, unless the table holds it or the
 * visitor has deleted it.
 */
async function keepReplaced(
  saved: SavedWork,
  note: Found | null,
  paper: WorkRecord | null,
): Promise<boolean> {
  if (!note || !paper || saved.is !== 'work') return true;
  const { doc, redo: undone } = saved.record;
  if (goesOver(paper, saved.record) || note.table?.gone.includes(documentId(doc))) return true;
  if (await isKept(saved.record)) return true;
  return keepFound({ doc, redo: undone });
}

/**
 * What takes the open flake's place once it has folded back, when it is not the visitor's own
 * work. After Keep cutting on a shelf flake, that flake is the work; the work it displaces goes
 * to the toast's Undo, unless it is the same flake. Otherwise the visitor's work comes back.
 */
function afterFolding(state: AppState): Partial<AppState> {
  const own = state.own ?? BLANK;
  const back = {
    own: null,
    opened: null,
    keepOpened: false,
    origin: 'work',
    history: own,
  } as const;
  if (state.origin === 'shared') return { ...back, revealedThisSession: false };
  if (!state.keepOpened || sameFlake(own.doc, state.history.doc)) return back;
  const after = state.history;
  return {
    ...back,
    history: after,
    discarded: replacing('shelf', own, after, state.discarded),
    // It has been seen open, so its next unfold is the quicker one.
    revealedThisSession: true,
  };
}

/**
 * Opens the page: a shared link first, read from the address before the saved work is restored,
 * then the saved work. A shared flake that decodes and replays in time is shown with the first
 * reveal and kept out of the saved work; one that does not opens the app normally with
 * `linkProblem` set: `bad` for a damaged link, `heavy` for one that holds more work than a link
 * may (told from the document, before any replay) or that takes too long to rebuild. The link of a
 * flake that is shown stays in the address until Make your own, so a reload shows it again; one that
 * does not open leaves the address at once. A link that a newer release made (`newer`) stays there:
 * the page is an old copy, and loading it again brings the release that opens the link. It makes no
 * difference whether the page runs in a tab or as an installed app, whose icon opens the address
 * without a link (`start_url` in `public/manifest.webmanifest`).
 * `readOwn` reads the saved work: null when there is none to use, or when the sheet has been touched
 * meanwhile (it is live after `START_WAIT_MS`).
 */
async function openPage(
  live: () => boolean,
  readOwn: () => Promise<History | null>,
): Promise<void> {
  const text = linkText();
  if (text === null) {
    const own = await readOwn();
    if (live()) arrive(own);
    return;
  }
  openedLink = text;
  // A link that holds too much work is turned away before a cut is replayed; one that passes and still
  // takes too long is given up in the replay. Both are `heavy`.
  const { history: shared, refused } = await linkAway(text, { ...OPEN_REPLAY, live });
  if (!live()) return;
  if (shared) {
    useStore.setState({ history: shared, origin: 'shared' });
    useStore.setState({ mode: 'revealing', revealedThisSession: true });
    const own = await readOwn();
    if (live()) arrive(own);
    return;
  }
  if (refused === 'newer') openedLink = null;
  else clearLink(text);
  const own = await readOwn();
  if (live()) arrive(own, { mode: 'cutting', linkProblem: refused });
}

/** True once the visitor has done anything to the sheet the page opened with. */
const isTouched = (): boolean => {
  const { origin, history } = useStore.getState();
  return origin === 'work' && history !== BLANK;
};

/** The saved work comes back: to the table, or held aside while a shared flake is on show. */
function arrive(own: History | null, more: Partial<AppState> = {}): void {
  const { origin, arrivals } = useStore.getState();
  const place = origin !== 'work' ? { own } : own ? { history: own, arrivals: arrivals + 1 } : {};
  useStore.setState({ ...place, ...more, restored: true, ready: true });
}

/**
 * Opens the page (`openPage`) and then saves every change to the visitor's own work, 300 ms after
 * it. Returns a function that stops both. The subscriber only saves; it never changes the store. A
 * change made just before a shelf flake opened is saved from the work held aside. The shelf is read
 * once too (`openShelf`). The work coming back as it was held, after a shared or shelf flake, is no
 * change: storage has it, or newer work of another tab.
 *
 * What an earlier visit saved is never lost to a save (`before` is what is known of it):
 * - Work that cannot be read, because it fails its check or its replay, opens a fresh sheet. The
 *   first save copies it to a key of its own as it takes its place, or does not take place
 *   (`saveWork`).
 * - While the read itself has failed, nothing is written, since good work may be there. A change
 *   reads again, and once more after each wait of `SAVE_AGAIN_MS`. Good work found then is put
 *   among the saved ones before the paper on the table is saved (`keepFound`); a sheet with nothing
 *   on it is not saved, so the work stays where it is and the next visit opens it.
 *
 * - Work that is read only after the sheet has been cut is put among the saved ones in the same way,
 *   and the toast says so and offers it back (`by: 'late'`). A sheet nobody has touched gives way to
 *   it, however late it comes.
 *
 * A page that goes away cannot count on the database (`unsaved.ts`). As it is hidden or closed it
 * leaves a note of what is not saved yet (`leave`), besides beginning the save. The page that comes
 * next puts everything in it where that page would have (`takeNotes`): the paper goes on the table if
 * the saved work is still what it was cut from, and among the saved ones if not. A note goes only
 * once the database holds what is in it.
 *
 * Nor is a paper that has just been put away: until the saved ones hold it, the save that would take
 * its last place in storage is held (`keepLeft`).
 *
 * A save that is refused is tried again after the same waits. When something the visitor made is
 * neither in the database nor in this page's note for some seconds, they are told, and told again
 * once it is kept after all (`keeping.ts`, `saveNews`).
 *
 * Only the tab that holds the lock (`paperLock.ts`) saves the work:
 * - The others keep what is cut in them among the saved ones (`setAside`) and say once that the
 *   paper is open in another tab. One that shows a shared flake is not in line for the lock.
 * - A tab that gets the lock looks at what is saved before it writes (`look`). It carries on from
 *   what it last read or wrote itself. Anything else is another tab's paper and is put among the
 *   saved ones first, and so is what it knows, if its own paper was cut while the other was open.
 * - One that is loaded again shows the work, which the other may have undone or replaced meanwhile.
 *   The paper it showed is then put among the saved ones, unless it is there (`keepShown`).
 * - A page that is hidden lets the lock go once its last save is made, and asks for it again if it
 *   comes back.
 *
 * A link set in the address of a page that is already open only fires `hashchange`, so the page is
 * loaded again and `openPage` reads the link as on arrival, whatever was on show. It is loaded again
 * too when the link of the flake on show has gone from the address, as by Back. A link that
 * is damaged, holds too much or is newer does not disturb the cutting view: it only gets its
 * message.
 */
export function connectAutosave(): () => void {
  let live = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The last save begun. The database writes in order, so when it is done the earlier ones are. */
  let saving: Promise<unknown> = Promise.resolve();
  /** Saves begun and not answered yet. */
  let underWay = 0;
  /**
   * What is saved as the work, as far as this tab may write there: `unknown` until a read made with
   * the lock has answered, `clear` when a save may write, or work that cannot be read and is copied
   * first.
   */
  let before: 'unknown' | 'clear' | Unreadable = 'unknown';
  /** What this tab last read or wrote as the work, and what `before` is while that is there. */
  let known: { saved: SavedWork; allows: 'clear' | Unreadable } | null = null;
  /** The look at what is saved, while it runs. */
  let looking: Promise<void> | null = null;
  /** How often the last change has been tried again. */
  let tries = 0;
  /** Saves begun so far. */
  let begun = 0;
  /** True when the paper has changed and could not be saved as the work yet. */
  let owed = false;
  /** True when the paper was changed while this tab was in line: from there it is a paper of its own. */
  let parted = false;
  /** How often this tab has got the lock. */
  let turns = 0;
  /** True from the page being hidden until it is shown again. */
  let away = false;
  /** True once another tab has been spoken of. */
  let said = false;
  /** Changes made to the paper so far, and whether the last of them is still to be stored. */
  let changes = 0;
  let unsaved = false;
  /** The work being written, not answered yet. */
  const flying = new Set<WorkRecord>();
  /** The note this page's paper came from, until that paper is stored. */
  let adopted: Found | null = null;
  /** The note whose paper opened this page, until that is saved as the work or the work is kept. */
  let overWork: Found | null = null;
  /** How long this page's last note was, in characters. */
  let noteSize = 0;
  /** True while this page has a note of its own. */
  let noted = false;
  /** True while that note holds everything that is not stored. */
  let noteHolds = false;
  /** True while the saved work takes its place, which is no change to it. */
  let arriving = false;
  /** True when a look found something new while the page was still opening. */
  let lookAgain = false;
  /** What the page before this one showed in this tab, until it is known to be kept. */
  let shown = readShown();
  /** Whether the page is still opening, may be tidied now, or has been. */
  let opened: 'not yet' | 'now' | 'tidied' = 'not yet';

  const lock = paperLock({
    granted: () => {
      turns += 1;
      before = 'unknown';
      if (known || owed) startLook();
    },
    soon: () => {
      // The visitor may have deleted this tab's draft in the other one. The paper is still on the
      // table here, so it is stored again now: this tab may close before it saves.
      const paper = work();
      if (parted && paper && hasWork(paper)) setAside(paper, stored(changes), saveAgain);
    },
    elsewhere: () => {
      if (!said) useStore.setState({ otherTab: true });
      said = true;
    },
  });
  savesWork = lock.holds;
  /**
   * An earlier visit may have ended with the paper in both places: it shows on the table only. Left
   * alone while another tab saves, which may have put the paper away and be about to save another.
   */
  const tidy = () => {
    const paper = work() ?? useStore.getState().own;
    if (!live || opened !== 'now' || before === 'unknown' || !paper) return;
    opened = 'tidied';
    shelve(paper, paper, null);
  };
  /** Notes a save as begun, until it is answered. */
  const track = (work: Promise<unknown>) => {
    underWay += 1;
    saving = work.finally(() => (underWay -= 1));
  };
  /** True when every record that storage has not taken is in this page's note: another may go. */
  const isNoted = () => unkept.size === 0 || noteHolds;
  /** Takes this page's notes away once there is nothing left in them that is not stored. */
  const clearNotes = () => {
    if (unsaved || !isNoted()) return;
    if (adopted) forgetFound(adopted);
    adopted = null;
    if (!noted || unkept.size > 0) return;
    forgetNote(noteKey(DRAFT));
    noted = false;
    noteHolds = false;
  };
  /** What to call once the paper as it was after `change` changes is stored. */
  const stored = (change: number) => () => {
    if (change === changes) unsaved = false;
    clearNotes();
    watch.stored();
  };
  /** Leaves a note of what is not stored yet: at once, since the page may be gone the next moment. */
  const leaveUnsaved = () => {
    const paper = unsaved ? work() : null;
    if (!paper && unkept.size === 0) return;
    const bases = [...(known?.saved.is === 'work' ? [known.saved.record] : []), ...flying].map(
      ({ doc }) => documentId(doc),
    );
    const { deleted } = useStore.getState();
    const wrote = leaveNote({
      tab: DRAFT,
      at: Date.now(),
      table: paper && {
        doc: paper.doc,
        redo: paper.redo,
        saves: lock.holds() || !lock.elsewhere(),
        bases: [...bases, ...(adopted?.table?.bases ?? [])],
        over: typeof before === 'object' || known?.allows instanceof Object,
        from: useStore.getState().takenUp.map(({ id }) => id),
        gone: deleted ? [deleted.id] : [],
      },
      aside: [...unkept].map((flake) => ({ ...flake, thumb: null })),
    });
    noted ||= wrote > 0;
    noteSize = wrote;
    noteHolds = wrote > 0;
    // Only now, so that the paper is in one of the two whenever the page ends.
    if (wrote > 0 && paper && adopted) forgetFound(adopted);
    if (noteHolds) watch.stored();
  };
  const watch = keepWatch({
    isKept: () => {
      const paper = unsaved ? work() : null;
      return noteHolds || (unkept.size === 0 && !(paper && hasWork(paper)));
    },
    // A note too long to be written at every change is still better than none.
    lastTry: () => {
      leaveUnsaved();
      return noteHolds;
    },
    lost: () => useStore.setState({ notKept: true, saveNews: { what: 'paper', seen: false } }),
    again: () => {
      const { saveNews } = useStore.getState();
      // Nothing to take back when it was not said yet.
      const silent = saveNews?.what === 'paper' && !saveNews.seen;
      useStore.setState({
        notKept: false,
        saveNews: silent ? null : { what: 'again', seen: false },
      });
    },
  });
  unkeptWatch = {
    waiting: () => {
      noteNow();
      watch.waiting();
    },
    stored: watch.stored,
  };
  /** The notes of other pages, but for the one on the table here. */
  const otherNotes = () => readNotes([noteKey(DRAFT)]).filter(({ text }) => text !== adopted?.text);
  /**
   * The note at every change, since a page that is busy as it is closed may never hear of it. One
   * that is too long to write between two cuts waits for the page to be hidden.
   */
  const noteNow = () => {
    noteHolds = false;
    if (noteSize <= NOTE_NOW_CHARS) leaveUnsaved();
  };
  /** Stores the records of a note; those that storage refuses are this page's to keep from now on. */
  const keepRecords = async (records: readonly ShelfFlake[]) => {
    for (const record of records) {
      waitFor(record);
      const done = record.folded
        ? (await keepFlake(record, null)) !== null
        : await restoreFlake(record);
      if (done) {
        unkept.delete(record);
        watch.stored();
      } else {
        watch.waiting();
        leaveUnsaved();
      }
    }
  };
  /**
   * Offers the papers that were put away (`leftOut`) to storage again. False when one is refused and
   * the work, as it is stored or about to be, is that paper or part of it: nothing may be saved over
   * it then.
   */
  const keepLeft = async (paper: WorkRecord): Promise<boolean> => {
    await keepRecords(leftOut(paper));
    const refused = leftOut(paper);
    if (shelvingLeft === 0) await useStore.getState().refreshShelf();
    const works = [...(known?.saved.is === 'work' ? [known.saved.record] : []), ...flying];
    return works.every(
      (there) =>
        goesOver(paper, there) ||
        !refused.some(({ doc }) => contains(doc, there.doc) || contains(there.doc, doc)),
    );
  };
  /**
   * What pages that have gone could not save, put where it belongs. With `adopt`, the newest paper
   * that goes on from `saved` is not stored but answered: it is what that page would have saved.
   */
  const takeNotes = async (saved: SavedWork, adopt: boolean): Promise<Found | null> => {
    const notes = otherNotes();
    if (notes.length === 0) return null;
    let next: Found | null = null;
    await shelved();
    for (const note of notes) {
      const place = placeOf(note, saved);
      await keepRecords(note.aside);
      if (place === 'table' && adopt && !next) next = note;
      else if ((place === 'held' || (await keepNoted(note))) && isNoted()) forgetFound(note);
    }
    await shelved();
    await useStore.getState().refreshShelf();
    return next;
  };
  /** Puts what this tab showed before it was loaded again among the saved ones, unless it is kept. */
  const keepShown = async (saved: SavedWork) => {
    const record = shown && putAway(shown, [], Date.now());
    const isWork = record && saved.is === 'work' && holds(saved.record, record);
    if (record && !isWork && !(await isKept(record))) {
      await keepRecords([record]);
      await shelved();
      await useStore.getState().refreshShelf();
      // Storage took neither the paper nor the note: the next page finds it where it is.
      if (!isNoted()) return;
    }
    shown = null;
    leaveShown(null);
  };
  /**
   * The saved work with the paper of a note in its place, if there is one that can be replayed.
   * `mayGoOver` is false while that paper may not be saved over it: `look` sees to it (`overWork`).
   */
  const readInto = async (
    saved: SavedWork,
  ): Promise<{ found: OwnWork; note: Found | null; mayGoOver: boolean }> => {
    const note = await takeNotes(saved, true);
    if (note?.table) {
      const { doc, redo: undone } = note.table;
      const found = await replayed({ is: 'work', record: { doc, redo: undone } }, () => live);
      if (found.is !== 'unreadable') {
        // Without the lock the page that saves may still be there, with that work on its table.
        const mayGoOver = lock.holds() && (await keepReplaced(saved, note, note.table));
        return { found, note, mayGoOver };
      }
    }
    return { found: await replayed(saved, () => live), note: null, mayGoOver: true };
  };
  /** Whether a save may take the place of `saved`, over which the paper of `note` goes. */
  const allowsOver = async (
    saved: SavedWork,
    note: Found | null,
    found: OwnWork,
  ): Promise<'clear' | Unreadable> => {
    if (saved.is === 'unreadable') return saved;
    const was = note?.table?.over ? await replayed(saved, () => live) : found;
    return was.is === 'unreadable' ? was : 'clear';
  };
  /**
   * The page has failed twice with the paper that would take the table, and the visitor chose a new
   * sheet: that paper is set aside, wherever it is. What is the saved work after that. Where it
   * cannot be set aside everything stays as it was.
   */
  const clearTable = async (saved: SavedWork): Promise<SavedWork> => {
    if (!live || !wantsNewSheet()) return saved;
    const note = await takeNotes(saved, true);
    if (!live) return saved;
    forgetNewSheet();
    const newer = note?.table ? { doc: note.table.doc, redo: note.table.redo } : null;
    if (!(await setWorkAside(saved, newer))) return saved;
    if (note && isNoted()) forgetFound(note);
    // This tab's own copy of it would bring it back among the saved ones.
    const papers = [newer, saved.is === 'work' ? saved.record : null];
    if (papers.some((paper) => paper && shown && holds(paper, shown))) {
      shown = null;
      leaveShown(null);
    }
    return { is: 'none' };
  };
  const readOwn = async (): Promise<History | null> => {
    const turn = lock.holds() ? turns : 0;
    const saved = await clearTable(await loadWork());
    // Cut already, without waiting any longer: `look` sees to what was saved.
    if (!live || isTouched()) return null;
    const { found, note, mayGoOver } = await readInto(saved);
    const allows = await allowsOver(saved, note, found);
    if (!live || isTouched()) return null;
    if (found.is !== 'failed' && saved.is !== 'failed') {
      known = { saved, allows };
      if (turn > 0 && turn === turns && mayGoOver) before = known.allows;
      // The lock came after the read had begun: another page may have saved in between.
      else if (lock.holds()) startLook();
    }
    // The sheet is empty for a reason: the paper is there, and a page of today's release opens it.
    if (found.is === 'unreadable' && found.newer) useStore.setState({ linkProblem: 'work' });
    if (found.is !== 'work') return null;
    if (note) {
      adopted = note;
      overWork = note;
      unsaved = true;
      changes += 1;
    }
    return found.history;
  };
  /** The visitor's own work, on the table or held aside; null while a shared flake shows. */
  const work = (): History | null => {
    const { origin, history, own } = useStore.getState();
    return origin === 'work' ? history : origin === 'shelf' ? own : null;
  };
  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    const paper = work();
    if (!paper) return;
    watch.waiting();
    if (!lock.holds()) {
      owed = true;
      setAside(paper, stored(changes), () => {
        if (!useStore.getState().shelf) void useStore.getState().refreshShelf();
        saveAgain();
      });
      return;
    }
    if (before === 'unknown') {
      owed = true;
      startLook();
      return;
    }
    if (shelvingLeft > 0 && (useStore.getState().takenUp.length > 0 || unkept.size > 0)) {
      // The records are written first, so none that this save takes away is written after it, and
      // no paper loses its place as the work before it has another.
      track(
        shelved().then(() => {
          saving = Promise.resolve();
          save();
          return saving;
        }),
      );
      return;
    }
    if (leftOut(paper).length === 0) {
      writeWork(paper, before);
      return;
    }
    track(
      keepLeft(paper).then((mayWrite) => {
        saving = Promise.resolve();
        if (!mayWrite) {
          owed = true;
          saveAgain();
          return saving;
        }
        const now = work();
        // Something has changed meanwhile: from the start.
        if (now !== paper || !lock.holds() || before === 'unknown' || shelvingLeft > 0) save();
        else writeWork(now, before);
        return saving;
      }),
    );
  };
  const writeWork = (paper: History, over: 'clear' | Unreadable) => {
    owed = false;
    const record = { doc: paper.doc, redo: paper.redo };
    track(over === 'clear' ? writeOrAgain(record) : saveOver(record, over));
  };
  const writeOrAgain = async (record: WorkRecord) => {
    if (!(await write(record))) saveAgain();
  };
  /** Writes the work, and lets go of the folded records it came from once it is there. */
  const write = async (record: WorkRecord, over?: Unreadable): Promise<boolean> => {
    begun += 1;
    const mine = begun;
    const isStored = stored(changes);
    flying.add(record);
    const { takenUp } = useStore.getState();
    let done = await saveWork(record, { over, takenUp, draft: DRAFT });
    if (done) {
      letGo(takenUp);
      // One that the paper does not hold, as after an Undo, is still saved: the menu shows it.
      const left = takenUp.filter((flake) => holds(record, flake));
      tell(left.map(({ id }) => id));
      const stays = left.length < takenUp.length;
      const unread = useStore.getState().shelf === null;
      if ((stays || unread) && shelvingLeft === 0) void useStore.getState().refreshShelf();
      // Put away once, and on the table again since. Not one that has left it as this was saved: the
      // next save goes over the work.
      const now = work();
      for (const flake of unkept)
        if (now && flake.folded && holds(now, flake) && holds(record, flake)) unkept.delete(flake);
    }
    // Records that cannot be taken away do not keep the work from being saved.
    else if (takenUp.length > 0 && mine === begun) done = await saveWork(record, { over });
    flying.delete(record);
    if (done) {
      known = { saved: { is: 'work', record }, allows: 'clear' };
      overWork = null;
      isStored();
    }
    // The one write that says nothing of the saved ones: were they dropped, this is when it shows.
    void isWhole();
    return done;
  };
  /** A save that did not take place is tried again, unless a newer change is waiting already. */
  const saveAgain = () => {
    const ms = SAVE_AGAIN_MS[tries];
    if (!live || timer !== undefined || ms === undefined) return;
    tries += 1;
    timer = setTimeout(save, ms);
  };
  /** The first save over work that cannot be read. One begun before it has answered does the same. */
  const saveOver = async (record: WorkRecord, over: Unreadable) => {
    if (await write(record, over)) before = 'clear';
    else if (before !== 'clear') saveAgain();
  };
  const startLook = () => {
    if (looking) return;
    const turn = turns;
    looking = look().finally(() => {
      looking = null;
      // The lock went and came back meanwhile: what was read no longer counts.
      if (live && turn !== turns && lock.holds()) startLook();
    });
    track(looking);
  };
  /** True while the page has only just opened: nothing has been done, and no other tab heard of. */
  const isFresh = () => {
    const { mode, origin, discarded } = useStore.getState();
    return changes === 0 && !said && mode === 'cutting' && origin === 'work' && !discarded;
  };
  /**
   * Reads what is there, sees that it is kept, and only then lets this tab save there. A change that
   * waits is then saved, as the paper is by now.
   */
  const look = async (): Promise<void> => {
    const turn = turns;
    const mayGoOn = () => live && turn === turns && lock.holds();
    const saved = await loadWork();
    if (!mayGoOn()) return;
    // The work could not be read as the page opened, but its paper came from a note that knew it.
    if (!known && adopted && saved.is !== 'failed' && placeOf(adopted, saved) === 'table') {
      const allows = await allowsOver(saved, adopted, { is: 'none' });
      if (!mayGoOn()) return;
      known = { saved, allows };
    }
    // The page this one took the place of was still saving as this one read.
    if (known && (!sameWork(saved, known.saved) || otherNotes().length > 0)) {
      if (opened === 'not yet') lookAgain = true;
      // A read that failed says nothing of the work this tab has read: nothing goes over that.
      else if (saved.is !== 'failed' && isFresh()) {
        const { found, note, mayGoOver } = await readInto(saved);
        const allows = await allowsOver(saved, note, found);
        if (!mayGoOn()) return;
        const isNew = note !== null || !sameWork(saved, known.saved);
        if (found.is === 'work' && isNew && isFresh()) {
          known = { saved, allows };
          before = mayGoOver ? allows : 'unknown';
          takeTable(found.history, note);
          tidy();
          return;
        }
      }
    }
    if (known && !parted && sameWork(saved, known.saved)) {
      if (opened !== 'not yet') await takeNotes(saved, false);
      if (!mayGoOn()) return;
      if (!(await keepReplaced(saved, overWork, work()))) {
        saveAgain();
        return;
      }
      overWork = null;
      if (!mayGoOn()) return;
      before = known.allows;
      tidy();
    } else {
      // The work could not be read until now, and nobody has touched the sheet.
      const wanted = opened !== 'not yet' && !known && !isTouched();
      const paper = work();
      // Another sheet with nothing on it is not worth a save where good work may be.
      if (!wanted && (!owed || !paper || !hasWork(paper))) return;
      const { found, note, mayGoOver } = await readInto(saved);
      const allows = await allowsOver(saved, note, found);
      if (!mayGoOn()) return;
      if (found.is === 'failed') {
        saveAgain();
        return;
      }
      if (wanted && !isTouched()) {
        if (saved.is !== 'failed') known = { saved, allows };
        before = known && mayGoOver ? allows : 'unknown';
        owed = false;
        if (found.is === 'work') takeTable(found.history, note);
        return;
      }
      const onTable = work();
      const change = changes;
      if (!onTable || !hasWork(onTable)) return;
      const same = found.is === 'work' && sameFlake(found.history.doc, onTable.doc);
      // Of one paper, each tab may have undone cuts of its own.
      const isSaved = same && parted && holds(found.history, onTable);
      const other = found.is === 'work' && !isSaved && !(same && holds(onTable, found.history));
      if (!mayGoOver || (other && !(await keepFound(found.history)))) {
        saveAgain();
        return;
      }
      if (note && other && isNoted()) forgetFound(note);
      else if (note && other) noteNow();
      else if (note) adopted = note;
      else if (isSaved) {
        // Both tabs have the same paper: it is saved. The next change is another paper, and this
        // one is then put away as any other tab's is.
        owed = false;
        stored(change)();
        return;
      }
      if (!mayGoOn()) return;
      if (other && !known) offerLate(found.history);
      before = allows;
      parted = false;
    }
    if (!owed) return;
    save();
    await saving;
  };
  /** Says that saved work which came late was put away, and offers it back while nothing changes. */
  const offerLate = (found: History) => {
    const { history, origin, discarded } = useStore.getState();
    if (origin !== 'work' || !hasWork(history)) return;
    const earlier = discarded?.after === history ? discarded : null;
    useStore.setState({ discarded: { by: 'late', before: found, after: history, earlier } });
  };
  /** Saved work that was read late takes a table nobody has touched. */
  const takeTable = (history: History, note: Found | null) => {
    arriving = true;
    arrive(history);
    arriving = false;
    if (note) takeOver(note);
  };
  /** The paper of a note is on the table: from here on it is this page's to save. */
  const takeOver = (note: Found) => {
    adopted = note;
    overWork = note;
    unsaved = true;
    changes += 1;
    settleNoted();
  };
  /** Goes on where the page that left the note was: its folded records, and its save. */
  const settleNoted = () => {
    const { shelf, takenUp } = useStore.getState();
    const from = adopted?.table?.from ?? [];
    const at = adopted?.at ?? 0;
    const came = (shelf ?? []).filter(
      ({ id, folded, createdAt }) => folded && createdAt <= at && from.includes(id),
    );
    if (shelf && came.length > 0)
      useStore.setState({
        takenUp: [...takenUp, ...came],
        shelf: shelf.filter((flake) => !came.includes(flake)),
      });
    if (work()) saveSoon();
  };
  const saveSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(save, AUTOSAVE_MS);
  };
  const unsubscribe = useStore.subscribe((state, prev) => {
    if (state.shelf !== prev.shelf) {
      clearNotes();
      // A paper was put away, and storage does not have it yet.
      if (unkept.size > 0) noteNow();
      // One that the note names may be stored by now, or deleted, and must not come back.
      else if (noted) leaveUnsaved();
    }
    // The saved work arriving is no change to it.
    if (arriving || !prev.ready || state.origin !== 'work') return;
    // A shelf flake that has become the work is saved as a change is.
    if (state.history === prev.history && state.origin === prev.origin) return;
    // A tab that has shown a shared flake is one more place for the paper from here on.
    lock.ask();
    if (state.origin !== prev.origin) {
      const { own } = prev;
      const same = own ? state.history === own : !hasWork(state.history);
      if (same && unsaved) saveSoon();
      if (same) return;
    }
    if (!lock.holds()) parted = true;
    unsaved = true;
    changes += 1;
    tries = 0;
    // Another sheet is another length.
    if (state.history.papers[0] !== prev.history.papers[0]) noteSize = 0;
    noteNow();
    saveSoon();
  });
  useStore.setState({ ready: false });
  const waited = setTimeout(() => useStore.setState({ ready: true }), START_WAIT_MS);
  if (linkText() === null) lock.ask();
  void Promise.all([openPage(() => live, readOwn), openShelf()]).then(() => {
    if (!live) return;
    if (!away && useStore.getState().origin !== 'shared') lock.ask();
    opened = 'now';
    tidy();
    if (shown && known) track(keepShown(known.saved));
    if (lookAgain && lock.holds()) startLook();
    if (adopted) settleNoted();
    // The read failed: once more in a moment, for a sheet that is still waiting for its paper.
    else if (!known && !isTouched()) saveAgain();
  });
  // A change made just before the page goes away is saved at once; a save already begun is waited for.
  const flush = async () => {
    if (timer !== undefined) save();
    if (underWay > 0) await saving;
  };
  saveNow = flush;
  isTableStored = async () => {
    await flush();
    return known?.saved.is !== 'work' || (await loadWork()).is === 'work';
  };
  /** The browser had dropped everything, and the saved ones are back: the paper on the table goes too. */
  const afterDrop = () => {
    if (!live) return;
    if (shelvingLeft === 0) void useStore.getState().refreshShelf();
    if (!lock.holds() || known?.saved.is !== 'work') return;
    unsaved = true;
    changes += 1;
    if (!work()) return;
    noteNow();
    saveSoon();
  };
  listen(afterDrop);
  const showing = (): WorkRecord | null => {
    const paper = work();
    return paper && hasUserCuts(paper) ? { doc: paper.doc, redo: paper.redo } : null;
  };
  const leave = async () => {
    away = true;
    leaveUnsaved();
    if (!shown) leaveShown(lock.holds() ? null : showing());
    lock.leaving();
    stopListening();
    // With nothing left to write the lock goes at once: a page that holds it may not be kept.
    const last = flush();
    if (underWay > 0) await last;
    if (away) lock.letGo();
  };
  // A phone may freeze or end a hidden page without another word.
  const hidden = () => {
    if (document.visibilityState !== 'hidden') return;
    leaveUnsaved();
    void flush();
  };
  const comeBack = ({ persisted }: PageTransitionEvent) => {
    if (!persisted) return;
    away = false;
    listen(afterDrop);
    if (!shown) leaveShown(null);
    if (useStore.getState().origin !== 'shared') lock.ask();
    void useStore.getState().refreshShelf();
  };
  const openLink = async () => {
    const text = linkText();
    // The same as on show, or none on show and none asked for: nothing to do.
    if (text === openedLink) return;
    const refused = text === null ? null : await refusalAway(text, OPEN_REPLAY);
    // The address may have changed again meanwhile; that change has its own event.
    if (!live || linkText() !== text) return;
    const { mode, origin } = useStore.getState();
    if (refused && mode === 'cutting' && origin === 'work') {
      if (refused !== 'newer') clearLink(text);
      useStore.setState({ linkProblem: refused });
      return;
    }
    // The save is finished before the page goes, so the next one reads it.
    await flush();
    await shelved();
    window.location.reload();
  };
  window.addEventListener('visibilitychange', hidden);
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', comeBack);
  window.addEventListener('hashchange', openLink);
  return () => {
    live = false;
    clearTimeout(timer);
    stopListening();
    watch.stop();
    lock.letGo();
    clearTimeout(waited);
    window.removeEventListener('visibilitychange', hidden);
    window.removeEventListener('pagehide', leave);
    window.removeEventListener('pageshow', comeBack);
    window.removeEventListener('hashchange', openLink);
    unsubscribe();
  };
}
