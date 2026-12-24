import { DECOR_STYLE } from '../core/decor.ts';
import { depthSteps } from '../core/document.ts';
import { useStore } from '../state/store.ts';
import { DECOR_SLIDERS, DECORATE, decorName } from './tools/constants.ts';
import type { Decorate } from './tools/decorate.ts';
import { usualDepth } from './tools/decorTile.ts';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * What a pending decoration can be tuned by, at the foot of the free area: its name (on an
 * upright phone, where no tooltip says it), Amount, and Depth for a style that stands in from an
 * edge. Shown only while a decoration is pending. Each slider keeps its last place per shelf.
 */
export function DecorSliders({ decorate }: { decorate: Decorate | null }) {
  const shown = useStore((s) => s.decorPending && s.tool === 'decor');
  const style = useStore((s) => s.decorStyle);
  const amounts = useStore((s) => s.decorAmount);
  const depths = useStore((s) => s.decorDepth);
  const setValue = useStore((s) => s.setDecorValue);
  if (!shown || !style) return null;
  const { shelf } = DECOR_STYLE[style];
  const [least, greatest] = depthSteps(style);
  const { width, amountStep, depthStep } = DECORATE.sliders;
  const rest = (): void => decorate?.adjust(true);
  return (
    <div className="decor-sliders" role="group" aria-label={decorName(style)}>
      <span className="decor-name" aria-hidden="true">
        {decorName(style)}
      </span>
      <label className="decor-slider">
        <span>{DECOR_SLIDERS.amount}</span>
        <input
          type="range"
          min={0}
          max={1}
          step={amountStep}
          value={amounts[shelf] ?? DECOR_STYLE[style].amount}
          style={{ width }}
          onChange={(e) => {
            setValue('amount', Number(e.target.value));
            decorate?.adjust(false);
          }}
          onPointerUp={rest}
          onKeyUp={rest}
        />
      </label>
      {shelf !== 'fills' && (
        <label className="decor-slider">
          <span>{DECOR_SLIDERS.depth}</span>
          <input
            type="range"
            min={least}
            max={greatest}
            step={depthStep}
            value={clamp(depths[shelf] ?? usualDepth(style), least, greatest)}
            style={{ width }}
            onChange={(e) => {
              setValue('depth', Number(e.target.value));
              decorate?.adjust(false);
            }}
            onPointerUp={rest}
            onKeyUp={rest}
          />
        </label>
      )}
    </div>
  );
}
