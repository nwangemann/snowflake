import { useEffect, useRef, type ReactNode } from 'react';
import { chosenTool, keepFocus } from './input/keptFocus.ts';

/**
 * The place in the dock where messages come and go. It is there before any of them, and stays: a
 * screen reader speaks what is put into a live region, and can miss one that arrives with its text.
 * A message that goes while its button has the focus gives it to the chosen tool, so the keyboard
 * is not sent back to the top of the page.
 */
export function Messages({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current ? keepFocus(ref.current, chosenTool) : undefined), []);
  return (
    <div ref={ref} className="messages" role="status" aria-atomic="false">
      {children}
    </div>
  );
}
