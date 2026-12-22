import type { ReactNode } from 'react';

/** One inline icon: a 24 px box drawn with the app's own 1.75 px round stroke, and at most one filled accent. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const ScissorsIcon = () => (
  <Icon>
    <circle cx="6" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
    <path d="M8.6 7.6 20 18.5M8.6 16.4 20 5.5" />
  </Icon>
);

export const StampIcon = () => (
  <Icon>
    <path d="M12 20.5 4.5 13a4.6 4.6 0 0 1 6.5-6.5l1 1 1-1a4.6 4.6 0 0 1 6.5 6.5z" />
  </Icon>
);

export const PatternIcon = () => (
  <Icon>
    <path d="M12 3.5 19.4 7.75v8.5L12 20.5 4.6 16.25v-8.5z" />
    <circle cx="12" cy="12" r="2.2" />
  </Icon>
);

export const SurpriseIcon = () => (
  <Icon>
    <path d="M12 3c.8 5.2 3.8 8.2 9 9-5.2.8-8.2 3.8-9 9-.8-5.2-3.8-8.2-9-9 5.2-.8 8.2-3.8 9-9z" />
  </Icon>
);

/**
 * A scrap of paper flying back along a curved arrow. The curve runs from the scrap to the head and
 * counts as 1 long, so a press can draw it on (`sweepArrow` in `Bar.tsx`). The scrap is the glyph's
 * filled accent: it empties when there is nothing to do.
 */
const FlyingScrap = () => (
  <>
    <path data-arrow="curve" pathLength="1" d="M17.5 11.5C16 5.8 8.6 4.6 4.4 9.8" />
    <path data-arrow="head" d="M4 4.6v5.6h5.6" />
    <path d="M12.8 15l7.2-1.6 1.4 6.8-4.9 1.3-2.7-1.9z" fill="currentColor" />
  </>
);

export const UndoIcon = () => (
  <Icon>
    <FlyingScrap />
  </Icon>
);

/** Undo's mirror: the scrap flies off again. */
export const RedoIcon = () => (
  <Icon>
    <g transform="matrix(-1 0 0 1 24 0)">
      <FlyingScrap />
    </g>
  </Icon>
);

export const MenuIcon = () => (
  <Icon>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Icon>
);

export const SoundOnIcon = () => (
  <Icon>
    <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
  </Icon>
);

export const SoundOffIcon = () => (
  <Icon>
    <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4zM16 9.5l5 5M21 9.5l-5 5" />
  </Icon>
);

export const CloseIcon = () => (
  <Icon>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);

export const ConfirmIcon = () => (
  <Icon>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
);

/** The flake glyph's drawing: arm length, where the barbs start and how long they are. */
const GLYPH = { arm: 10, barbAt: 0.55, barbLength: 3.5, barbSpread: Math.PI / 4 } as const;

const at = (r: number, angle: number): string =>
  `${(12 + r * Math.cos(angle)).toFixed(2)} ${(12 + r * Math.sin(angle)).toFixed(2)}`;

/** A small snowflake with `n` arms, for the Points choices. */
export function PointsGlyph({ n }: { n: number }) {
  const parts: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const base = GLYPH.arm * GLYPH.barbAt;
    parts.push(`M12 12L${at(GLYPH.arm, a)}`);
    for (const side of [-1, 1]) {
      const tip = a + side * (Math.PI - GLYPH.barbSpread);
      const x = 12 + base * Math.cos(a);
      const y = 12 + base * Math.sin(a);
      parts.push(
        `M${x.toFixed(2)} ${y.toFixed(2)}L${(x + GLYPH.barbLength * Math.cos(tip)).toFixed(2)} ${(y + GLYPH.barbLength * Math.sin(tip)).toFixed(2)}`,
      );
    }
  }
  return (
    <Icon>
      <path d={parts.join('')} />
    </Icon>
  );
}
