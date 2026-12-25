import { memo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { cutLinesPath, foldLines, placing, regionPath, type Place } from '../core/drawing.ts';
import { currentPaper, type History } from '../core/history.ts';
import { sheetRegion } from '../core/paper.ts';
import type { Vec2 } from '../core/symmetry.ts';
import { print } from '../design/tokens.ts';
import { OPEN_SPIN } from '../scene/layout.ts';
import { PRINT } from './constants.ts';

const line = (place: Place, from: Vec2, to: Vec2) => {
  const [x1, y1] = place(from);
  const [x2, y2] = place(to);
  return { x1, y1, x2, y2 };
};

/** While the page is printed its title is `name`: a browser names the PDF it saves after the title. */
function usePrintTitle(name: string): void {
  useEffect(() => {
    let title: string | null = null;
    const before = () => {
      title ??= document.title;
      document.title = name;
    };
    const after = () => {
      if (title !== null) document.title = title;
      title = null;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      after();
    };
  }, [name]);
}

/**
 * The page the browser prints while the open flake is on show, in place of the screen: the sheet
 * with its fold lines dashed and numbered in folding order, and the folded wedge at the same scale
 * with the cuts as solid lines and the waste shaded. One drawing in millimeters, sized to fit A4
 * and Letter. It sits beside the app's root and shows only in print.
 */
export const PrintTemplate = memo(function PrintTemplate({
  history,
  name,
  label,
}: {
  history: History;
  name: string;
  label: string;
}) {
  usePrintTitle(name);
  const { page, text, stroke, sheet, wedge, notes, decimals } = PRINT;
  const { plan } = history;
  const paper = currentPaper(history);
  const radius = sheet.across / 2;
  const onSheet = placing(OPEN_SPIN, radius, [page.width / 2, sheet.top + radius]);
  const onWedge = placing(0, radius, [wedge.left, wedge.bottom]);
  const folds = foldLines(plan);
  const corners = folds.map(({ end }) => onSheet(end).join(' ')).join('L');
  const [centre, a, b] = [plan.wedge[0]!, plan.wedge[1]!, plan.wedge[2]!];
  const dashed = {
    stroke: print.fold,
    strokeWidth: stroke.fold,
    strokeDasharray: stroke.dash,
  };
  return createPortal(
    <svg
      className="print-template"
      role="img"
      aria-label={`Print template: ${name}`}
      width={`${page.width}mm`}
      height={`${page.height}mm`}
      viewBox={`0 0 ${page.width} ${page.height}`}
      fill={print.ink}
      fontSize={text.body}
    >
      <text x={0} y={text.titleBase} fontSize={text.title} fontWeight="600">
        {name}
      </text>
      <text x={page.width} y={text.titleBase} textAnchor="end">
        {label}
      </text>

      <path d={`M${corners}Z`} fill="none" stroke={print.ink} strokeWidth={stroke.sheet} />
      {folds.map(({ end }) => (
        <line key={end.join()} {...line(onSheet, centre, end)} {...dashed} />
      ))}
      {folds.map(({ end, fold }) => {
        const [x, y] = onSheet([end[0] * sheet.numberAt, end[1] * sheet.numberAt]);
        return (
          <g key={end.join()}>
            <circle cx={x} cy={y} r={sheet.numberRadius} fill={print.ground} />
            <text x={x} y={y} textAnchor="middle" dominantBaseline="central">
              {fold}
            </text>
          </g>
        );
      })}

      <path d={regionPath(sheetRegion(plan), onWedge, decimals)} fill={print.waste} />
      <path d={regionPath(paper, onWedge, decimals)} fill={print.ground} fillRule="evenodd" />
      <line {...line(onWedge, centre, a)} {...dashed} />
      <line {...line(onWedge, centre, b)} {...dashed} />
      <line {...line(onWedge, a, b)} stroke={print.ink} strokeWidth={stroke.sheet} />
      <path
        d={cutLinesPath(plan, paper, onWedge, decimals)}
        fill="none"
        stroke={print.ink}
        strokeWidth={stroke.cut}
        strokeLinejoin="round"
        strokeLinecap="round"
      />

      <text x={notes.left} y={notes.top}>
        {[
          ...plan.accordions.map((parts, i) => `${i + 1} ${PRINT.foldNames[parts]}`),
          '',
          ...PRINT.howTo,
        ].map((words, i) => (
          <tspan key={`${i} ${words}`} x={notes.left} y={notes.top + i * text.leading}>
            {words}
          </tspan>
        ))}
      </text>
    </svg>,
    document.body,
  );
});
