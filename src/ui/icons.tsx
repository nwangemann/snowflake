import type { ReactNode } from 'react';
import { GLYPHS, TWINKLE } from './constants.ts';

/** The star of Surprise, from its top point round. */
const STAR = 'M12 3c.8 5.2 3.8 8.2 9 9-5.2.8-8.2 3.8-9 9-.8-5.2-3.8-8.2-9-9 5.2-.8 8.2-3.8 9-9z';

/** One inline icon: drawn with the app's own round stroke, as wide on screen at any size, and at most one filled accent. */
function Icon({ size = GLYPHS.size, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      className="icon"
      viewBox={`0 0 ${GLYPHS.box} ${GLYPHS.box}`}
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={(GLYPHS.stroke * GLYPHS.box) / size}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

// The tools' glyphs each carry one small touch of paper, filled: the family of Undo and Redo's scrap.

/** Scissors, and the notch they have just cut. */
export const ScissorsIcon = ({ size = GLYPHS.tool }: { size?: number }) => (
  <Icon size={size}>
    <circle cx="5.5" cy="6" r="2.9" />
    <circle cx="5.5" cy="18" r="2.9" />
    <path d="M8 7.6 18.5 18.5M8 16.4 18.5 5.5" />
    <path d="M17.6 12l3.6-2v4z" fill="currentColor" />
  </Icon>
);

/** A heart punched in a sheet with one corner folded over. */
export const StampIcon = () => (
  <Icon size={GLYPHS.tool}>
    <path d="M15 3.5H5.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V9" />
    <path d="M15 3.5V9h5.5z" fill="currentColor" />
    <path d="M11.5 17.6 7.9 14a2.3 2.3 0 0 1 3.2-3.2l.4.4.4-.4a2.3 2.3 0 0 1 3.2 3.2z" />
  </Icon>
);

/** A cell of a pattern with one corner folded over. */
export const PatternIcon = () => (
  <Icon size={GLYPHS.tool}>
    <path d="M15.3 5.4 12 3.5 4.6 7.75v8.5L12 20.5l7.4-4.25V12.2" />
    <path d="M15.3 5.4l4.1 6.8-3.9-2z" fill="currentColor" />
    <circle cx="11" cy="13" r="2" />
  </Icon>
);

/** A round corner of paper with a row of beads set in from its edge, and its point folded over. */
export const DecorateIcon = () => (
  <Icon size={GLYPHS.tool}>
    <path d="M3.5 20.5A17 17 0 0 1 20.5 3.5V15L15 20.5z" />
    <path d="M20.5 15H15v5.5z" fill="currentColor" />
    <circle cx="8.8" cy="17.2" r="1.3" />
    <circle cx="11.9" cy="11.9" r="1.3" />
    <circle cx="17.2" cy="8.8" r="1.3" />
  </Icon>
);

/** A paper star creased along its middle. The last path is the glint that runs round it. */
export const SurpriseIcon = () => (
  <Icon size={GLYPHS.tool}>
    <path d={STAR} />
    <path d="M12 12h9c-5.2.8-8.2 3.8-9 9z" fill="currentColor" stroke="none" />
    <path
      d={STAR}
      data-glint=""
      pathLength="1"
      stroke="var(--amber)"
      strokeDasharray={`${TWINKLE.share} 1`}
      opacity="0"
    />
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

// The card's glyphs: what each action hands over, or where it leads.

/** A picture in its frame: a slope under a moon. */
export const PictureIcon = () => (
  <Icon>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <path d="M4 16.5l4.5-4.5 4.5 4.5 2.5-2.5 4.5 4.5" />
    <circle cx="15.5" cy="9" r="1.6" fill="currentColor" stroke="none" />
  </Icon>
);

/** An arrow leaving a tray. */
export const ShareIcon = () => (
  <Icon>
    <path d="M12 14.5v-11M8 7.5l4-4 4 4" />
    <path d="M7.5 11H6a2 2 0 0 0-2 2v5.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V13a2 2 0 0 0-2-2h-1.5" />
  </Icon>
);

/** A fresh sheet with one corner folded over. */
export const SheetIcon = () => (
  <Icon>
    <path d="M15 3.5H5.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V9" />
    <path d="M15 3.5V9h5.5z" fill="currentColor" />
  </Icon>
);

/** A phone with a star on its screen. */
export const WallpaperIcon = () => (
  <Icon>
    <rect x="7" y="2.5" width="10" height="19" rx="2" />
    <path
      d="M12 8.6l1.1 2.3 2.3 1.1-2.3 1.1-1.1 2.3-1.1-2.3-2.3-1.1 2.3-1.1z"
      fill="currentColor"
      stroke="none"
    />
  </Icon>
);

/** A letter on the line it is signed on. */
export const InitialsIcon = () => (
  <Icon>
    <path d="M7 15.5L12 3.5l5 12" />
    <path d="M8.7 11.5h6.6" />
    <path d="M4 20.5h16" />
  </Icon>
);

/** A printer with its sheet coming out. */
export const PrinterIcon = () => (
  <Icon>
    <path d="M7 8.5v-5h10v5" />
    <path d="M7 17.5H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
    <path d="M7 14h10v6.5H7z" fill="currentColor" />
  </Icon>
);

/** An outline with the point a cutter starts from. */
export const OutlineIcon = () => (
  <Icon>
    <path d="M12 4.5l6.5 3.75v7.5L12 19.5l-6.5-3.75v-7.5z" strokeDasharray="3 2.6" />
    <path d="M10.4 2.9h3.2v3.2h-3.2z" fill="currentColor" />
  </Icon>
);

/** One sheet, and a second behind it. */
export const TwinIcon = () => (
  <Icon>
    <rect x="3.5" y="8.5" width="12" height="12" rx="2" />
    <path d="M8.5 8.5v-3a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-3" />
  </Icon>
);

export const DeleteIcon = () => (
  <Icon>
    <path d="M4.5 6.5h15M9.5 6.5v-2h5v2" />
    <path d="M6.5 6.5l.9 12.6a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4l.9-12.6" />
  </Icon>
);

export const BackIcon = () => (
  <Icon>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Icon>
);
