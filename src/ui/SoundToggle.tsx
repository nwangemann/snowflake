import { KEYS } from './constants.ts';
import { SoundOffIcon, SoundOnIcon } from './icons.tsx';
import { sound } from './sound.ts';
import { letterKey, tip } from './tips.ts';
import { useMuted } from './useMuted.ts';

/**
 * The sound switch, the same wherever it stands; `className` gives it its place. On, it keeps the
 * plain look of a button at rest instead of the amber "on" the tools wear: the speaker's waves, or
 * the cross in their place, tell on from off.
 */
export function SoundToggle({ className = '' }: { className?: string }) {
  const muted = useMuted();
  return (
    <button
      type="button"
      className={`control sound-toggle ${className}`.trimEnd()}
      aria-label="Sound"
      aria-pressed={!muted}
      {...tip(muted ? 'Sound is off' : 'Sound is on', letterKey(KEYS.mute))}
      onClick={() => sound.toggle()}
    >
      {muted ? <SoundOffIcon /> : <SoundOnIcon />}
    </button>
  );
}
