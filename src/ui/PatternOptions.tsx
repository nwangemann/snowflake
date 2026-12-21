import { useRef } from 'react';
import { MOTIFS } from '../core/patterns.ts';
import { useStore } from '../state/store.ts';
import { PATTERNS } from './tools/constants.ts';
import { swatchPath } from './tools/patternSwatch.ts';

const SHAPES = [
  { id: 'circle', label: 'Round' },
  { id: 'square', label: 'Square' },
] as const;

const STEPS = 360 / PATTERNS.angleStepDeg;

/** A small dial for the lattice angle: drag round it, or use the arrow keys; it moves in 15° steps. */
function AngleKnob() {
  const angle = useStore((s) => s.patternAngle);
  const set = useStore((s) => s.setPattern);
  const ref = useRef<HTMLButtonElement>(null);
  const step = PATTERNS.angleStepDeg;
  const wrap = (deg: number): number => (((Math.round(deg / step) % STEPS) + STEPS) % STEPS) * step;
  const fromPointer = (event: { clientX: number; clientY: number }): void => {
    const rect = ref.current!.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    if (Math.hypot(dx, dy) < 4) return;
    // The screen's y points down, the paper's up: a needle that turns left is a positive angle.
    set({ patternAngle: wrap((Math.atan2(-dy, dx) * 180) / Math.PI) });
  };
  return (
    <button
      ref={ref}
      type="button"
      role="slider"
      className="angle-knob"
      aria-label="Pattern angle"
      aria-valuemin={0}
      aria-valuemax={360 - step}
      aria-valuenow={angle}
      aria-valuetext={`${angle} degrees`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        fromPointer(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e);
      }}
      onKeyDown={(e) => {
        const delta =
          e.key === 'ArrowRight' || e.key === 'ArrowUp'
            ? step
            : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
              ? -step
              : 0;
        if (delta === 0) return;
        e.preventDefault();
        set({ patternAngle: wrap(angle + delta) });
      }}
    >
      <svg
        viewBox="-22 -22 44 44"
        width={PATTERNS.knob.size}
        height={PATTERNS.knob.size}
        aria-hidden="true"
      >
        <circle r="15" fill="none" stroke="currentColor" strokeWidth="1.75" opacity="0.5" />
        <line
          x1="0"
          y1="0"
          x2={PATTERNS.knob.needle}
          y2="0"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          transform={`rotate(${-angle})`}
        />
      </svg>
    </button>
  );
}

/** The pattern tool's options: motif swatches, patch shape, lattice angle and density. */
export function PatternOptions() {
  const motif = useStore((s) => s.patternMotif);
  const shape = useStore((s) => s.patternShape);
  const density = useStore((s) => s.patternDensity);
  const set = useStore((s) => s.setPattern);
  return (
    <div className="pattern-options">
      <div className="swatches" role="group" aria-label="Patterns">
        {MOTIFS.map((id) => (
          <button
            key={id}
            type="button"
            className="stamp-icon swatch"
            aria-label={id}
            aria-pressed={motif === id}
            onClick={() => set({ patternMotif: id })}
          >
            <svg
              viewBox="0 0 24 24"
              width={PATTERNS.swatch.size}
              height={PATTERNS.swatch.size}
              fill="currentColor"
              aria-hidden="true"
            >
              <path d={swatchPath(id)} />
            </svg>
          </button>
        ))}
      </div>
      <div className="segmented" role="group" aria-label="Patch shape">
        {SHAPES.map((s) => (
          <button
            key={s.id}
            type="button"
            className="segment"
            aria-pressed={shape === s.id}
            onClick={() => set({ patternShape: s.id })}
          >
            {s.label}
          </button>
        ))}
      </div>
      <AngleKnob />
      <label className="density">
        <span className="visually-hidden">Density</span>
        <input
          type="range"
          min={0}
          max={1}
          step={PATTERNS.density.step}
          value={density}
          style={{ width: PATTERNS.density.width }}
          onChange={(e) => set({ patternDensity: Number(e.target.value) })}
        />
      </label>
    </div>
  );
}
