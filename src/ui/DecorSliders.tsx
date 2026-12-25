import type { CSSProperties } from 'react';
import { DECOR_STYLE } from '../core/decor.ts';
import { depthSteps } from '../core/document.ts';
import { useStore } from '../state/store.ts';
import { Segmented } from './Segmented.tsx';
import {
  DECOR_SLIDERS,
  DECOR_WHERE,
  DECORATE,
  decorName,
  percent,
  setName,
} from './tools/constants.ts';
import type { Decorate } from './tools/decorate.ts';
import { usualDepth } from './tools/decorTile.ts';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * What a pending decoration can be tuned by, at the foot of the free area: its name (on an
 * upright phone, where no tooltip says it), Amount, and Depth for a style that stands in from an
 * edge, and "Just here", which turns a drag on the paper into a brush that keeps the decoration
 * to where it passes. Shown only while a decoration is pending. Each slider keeps its last place
 * per shelf, and Amount one for the sets, which have neither of the others; Depth shows where a border went that was moved in past one already there.
 * For a border on a sheet with windows, the switch Rim, Windows, Both stands above them, on a line
 * of its own, so that nothing else moves as it comes and goes.
 */
export function DecorSliders({ decorate }: { decorate: Decorate | null }) {
  const shown = useStore((s) => s.decorPending && s.tool === 'decor');
  const style = useStore((s) => s.decorStyle);
  const set = useStore((s) => s.decorSet);
  const setAmount = useStore((s) => s.decorSetAmount);
  const amounts = useStore((s) => s.decorAmount);
  const depths = useStore((s) => s.decorDepth);
  const depthNow = useStore((s) => s.decorDepthNow);
  const where = useStore((s) => s.decorWhereNow);
  const brush = useStore((s) => s.decorBrush);
  const setValue = useStore((s) => s.setDecorValue);
  if (!shown || !(style || set)) return null;
  const shelf = style && DECOR_STYLE[style].shelf;
  const [least, greatest] = style ? depthSteps(style) : [0, 0];
  const name = style ? decorName(style) : set ? setName(set) : '';
  const { width, amountStep, depthStep } = DECORATE.sliders;
  const amount = style && shelf ? (amounts[shelf] ?? DECOR_STYLE[style].amount) : setAmount;
  const depth = style && shelf ? (depthNow ?? depths[shelf] ?? usualDepth(style)) : least;
  const inward = clamp(depth, least, greatest);
  const rest = (): void => decorate?.adjust(true);
  return (
    <>
      {where && (
        <div className="decor-where">
          <Segmented
            label="Where the border goes"
            options={DECOR_WHERE}
            value={where}
            choose={(next) => decorate?.place(next)}
          />
        </div>
      )}
      <div
        className="decor-sliders"
        role="group"
        aria-label={name}
        style={{ '--decor-slider': `${width}px` } as CSSProperties}
      >
        <span className="decor-name" aria-hidden="true">
          {name}
        </span>
        <label className="decor-slider">
          <span>{DECOR_SLIDERS.amount}</span>
          <input
            type="range"
            min={0}
            max={1}
            step={amountStep}
            value={amount}
            aria-valuetext={percent(amount)}
            onChange={(e) => {
              setValue('amount', Number(e.target.value));
              decorate?.adjust(false);
            }}
            onPointerUp={rest}
            onKeyUp={rest}
          />
        </label>
        {style && shelf && shelf !== 'fills' && (
          <label className="decor-slider">
            <span>{DECOR_SLIDERS.depth}</span>
            <input
              type="range"
              min={least}
              max={greatest}
              step={depthStep}
              value={inward}
              aria-valuetext={percent((inward - least) / (greatest - least))}
              onChange={(e) => {
                setValue('depth', Number(e.target.value));
                decorate?.adjust(false);
              }}
              onPointerUp={rest}
              onKeyUp={rest}
            />
          </label>
        )}
        {style && (
          <button
            type="button"
            className="control decor-brush"
            aria-pressed={brush}
            onClick={() => decorate?.brush(!brush)}
          >
            {DECORATE.brush.label}
          </button>
        )}
      </div>
    </>
  );
}
