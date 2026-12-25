import { useMemo, type Ref } from 'react';
import { nameOf } from '../core/naming.ts';
import { userCuts } from '../core/shapes.ts';
import { selectNamed, useStore } from '../state/store.ts';
import { SPOKEN } from './constants.ts';

/** The stage's canvas, a picture to a screen reader: the folded paper, or the open snowflake. */
export function StageCanvas({ ref }: { ref: Ref<HTMLCanvasElement> }) {
  const doc = useStore((s) => selectNamed(s).doc);
  const open = useStore((s) => s.mode === 'present');
  const label = useMemo(
    () => (open ? SPOKEN.open(nameOf(doc).name, doc.n) : SPOKEN.wedge(userCuts(doc))),
    [doc, open],
  );
  return <canvas ref={ref} className="layer stage" role="img" aria-label={label} />;
}
