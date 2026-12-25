import { useEffect, useRef, type ReactNode } from 'react';

/**
 * The place in the dock where messages come and go. It is there before any of them, and stays: a
 * screen reader speaks what is put into a live region, and can miss one that arrives with its text.
 * A message that goes while its button has the focus gives it to the chosen tool, so the keyboard
 * is not sent back to the top of the page.
 */
export function Messages({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    let held: Element | null = null;
    // Some browsers say a removed button was left, others do not: it is held until the focus lands
    // somewhere else, or a press puts it nowhere.
    const onFocus = ({ target }: FocusEvent) => {
      held =
        target instanceof Element && box.contains(target) && target.matches(':focus-visible')
          ? target
          : null;
    };
    const onPress = () => {
      held = null;
    };
    const gone = new MutationObserver(() => {
      if (!held || held.isConnected) return;
      held = null;
      if (document.activeElement === document.body)
        document.querySelector<HTMLElement>('.tools [aria-pressed="true"]')?.focus();
    });
    document.addEventListener('focusin', onFocus);
    document.addEventListener('pointerdown', onPress, true);
    gone.observe(box, { childList: true, subtree: true });
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('pointerdown', onPress, true);
      gone.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className="messages" role="status" aria-atomic="false">
      {children}
    </div>
  );
}
