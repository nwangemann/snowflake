import { useStore } from '../state/store.ts';
import { SoundToggle } from './SoundToggle.tsx';

/** The sound switch among the page's controls, shown from the first cut on (and on return visits). */
export function MuteButton() {
  const shown = useStore((s) => s.introSeen);
  return shown ? <SoundToggle className="mute-button" /> : null;
}
