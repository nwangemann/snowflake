import { useStore } from '../state/store.ts';

/** The one filled amber button, top right: it unfolds the paper. */
export function UnfoldButton() {
  const unfold = useStore((s) => s.unfold);
  return (
    <button type="button" className="unfold-button" onClick={unfold}>
      Unfold
    </button>
  );
}
