import { useStore } from '../state/store.ts';
import { SoundOffIcon, SoundOnIcon } from './icons.tsx';
import { sound } from './sound.ts';
import { useMuted } from './useMuted.ts';

/** The sound switch beside the menu button, shown from the first cut on (and on return visits). */
export function MuteButton() {
  const muted = useMuted();
  const shown = useStore((s) => s.introSeen);
  if (!shown) return null;
  return (
    <button
      type="button"
      className="control mute-button"
      aria-label="Sound"
      aria-pressed={!muted}
      title={muted ? 'Sound is off (M)' : 'Sound is on (M)'}
      onClick={() => sound.toggle()}
    >
      {muted ? <SoundOffIcon /> : <SoundOnIcon />}
    </button>
  );
}
