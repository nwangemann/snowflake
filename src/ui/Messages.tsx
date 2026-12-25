import type { ReactNode } from 'react';

/**
 * The place in the dock where messages come and go. It is there before any of them, and stays: a
 * screen reader speaks what is put into a live region, and can miss one that arrives with its text.
 */
export function Messages({ children }: { children: ReactNode }) {
  return (
    <div className="messages" role="status" aria-atomic="false">
      {children}
    </div>
  );
}
