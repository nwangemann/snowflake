import { useEffect, useRef } from 'react';
import { attachTooltips } from './tooltip.ts';

/**
 * The one tooltip, shared by every control that has a `tip`. Assistive technology does not need it:
 * a control has its name already, and its key in `aria-keyshortcuts`.
 */
export function Tooltip() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current ? attachTooltips(ref.current) : undefined), []);
  return (
    <div ref={ref} className="tooltip" popover="manual" aria-hidden="true">
      <span className="tooltip-name" />
      <span className="tooltip-key" />
    </div>
  );
}
