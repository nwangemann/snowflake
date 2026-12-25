import { memo, useEffect, useMemo, useState, type AnimationEvent, type CSSProperties } from 'react';
import { DRAWING } from '../core/drawing.ts';
import { currentPaper, type History } from '../core/history.ts';
import { pickOf, type FlakeName } from '../core/naming.ts';
import { traitsOf } from '../core/traits.ts';
import { LABEL, SEAL } from './constants.ts';
import { emsOf } from './nameWidth.ts';
import { outlineOf } from './outline.ts';

const { half } = DRAWING;
const SEAL_BOX = `${-half} ${-half} ${2 * half} ${2 * half}`;

/**
 * The flake's own outline, small: the mark on its label. It comes a frame or two after the flake
 * it is for; until then the last one stays.
 */
const Seal = memo(function Seal({ history }: { history: History | null }) {
  const [path, setPath] = useState('');
  useEffect(() => {
    if (!history) return;
    let live = true;
    void outlineOf(history).then((made) => {
      if (live) setPath(made);
    });
    return () => {
      live = false;
    };
  }, [history]);
  return (
    <svg
      className="card-seal"
      width={SEAL.size}
      height={SEAL.size}
      viewBox={SEAL_BOX}
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
});

/** The name as separate letters, each waiting its turn. */
function Letters({ name }: { name: string }) {
  const last = name.length - 1;
  return [...name].map((letter, i) => (
    // The letters of one name never change places.
    // oxlint-disable-next-line react/no-array-index-key
    <span key={i} className="card-letter" style={{ '--turn': i / last } as CSSProperties}>
      {letter}
    </span>
  ));
}

/**
 * The label of an open flake: `over` it, in small type, which of the visitor's flakes it is (or
 * who it is from); its seal and its name; its number and date; what was made; and the line it
 * always carries. While `arriving` the name sets in letter by letter, then `onArrived` is called
 * and it is plain text again. The seal needs the flake unfolded, so it is made only once `drawn`;
 * its place is kept until then, and the card does not change size.
 */
export function CardLabel({
  history,
  title,
  over,
  date,
  drawn,
  arriving,
  onArrived,
}: {
  history: History;
  title: FlakeName;
  over: string | null;
  date: string;
  drawn: boolean;
  arriving: boolean;
  onArrived: () => void;
}) {
  const { doc, plan } = history;
  const traits = useMemo(() => traitsOf(doc, plan, currentPaper(history)), [history, doc, plan]);
  const line = useMemo(
    () => LABEL.lines[pickOf(doc, LABEL.lines.length)]!(title.name),
    [doc, title],
  );
  const wears = LABEL.wears(traits);
  const letterDone = (event: AnimationEvent<HTMLElement>) => {
    if (event.target === event.currentTarget.lastElementChild) onArrived();
  };
  return (
    <>
      {over !== null && <p className="card-over">{over}</p>}
      <div className="card-title">
        <Seal history={drawn ? history : null} />
        <h2
          className="card-name"
          style={{ '--name-ems': emsOf(title.name) } as CSSProperties}
          onAnimationEnd={letterDone}
        >
          {arriving ? <Letters name={title.name} /> : title.name}
        </h2>
      </div>
      <p className="card-meta">
        <span className="card-number">{title.label}</span>
        <span className="card-dot"> · </span>
        <span className="card-date">{date}</span>
      </p>
      <p className="card-facts" data-wears={wears !== null}>
        {LABEL.facts(traits)}
        <span className="card-open"> · {LABEL.open(traits)}</span>
        {wears !== null && <span className="card-wears"> · {wears}</span>}
      </p>
      <p className="card-line">{line}</p>
    </>
  );
}
