// The `?perf` readout: a few small lines under the top row with how the stage is drawing over
// the last second (frames a second, the time between frames and each frame's own work, average
// and worst after ≤), the last frame's draw calls and triangles, and the main thread's long
// tasks (over 50 ms) where the browser reports them; and the app's version. It reads the stage's frame record a few
// times a second and draws nothing per frame itself; it exists only when the URL asks for it.

import type { FrameStats } from '../scene/frameStats.ts';
import { PERF_READOUT } from './constants.ts';

/** True when the URL carries `?perf`. */
export const perfWanted = (): boolean => new URLSearchParams(window.location.search).has('perf');

const ms = (v: number): string => v.toFixed(1);

/** One reading of the record over the last `windowMs` before `now`. */
export function readStats(stats: FrameStats, now: number): string {
  const size = stats.times.length;
  const newest = stats.count - 1;
  const oldest = Math.max(0, stats.count - size);
  let frames = 0;
  let first = 0;
  let last = 0;
  let gaps = 0;
  let gapSum = 0;
  let gapMax = 0;
  let workSum = 0;
  let workMax = 0;
  let after = Number.NaN;
  for (let n = newest; n >= oldest; n--) {
    const t = stats.times[n % size]!;
    if (now - t > PERF_READOUT.windowMs) break;
    const w = stats.work[n % size]!;
    frames += 1;
    workSum += w;
    workMax = Math.max(workMax, w);
    if (frames === 1) last = t;
    first = t;
    // Frames further apart than `gapMs` are separate runs (the stage rests between them).
    if (after - t <= PERF_READOUT.gapMs) {
      gaps += 1;
      gapSum += after - t;
      gapMax = Math.max(gapMax, after - t);
    }
    after = t;
  }
  const calls = `${stats.calls} calls · ${stats.triangles} tris`;
  if (frames === 0) return `still\n${calls}`;
  if (gaps === 0) return `${frames} frame\nwork ${ms(workMax)} ms\n${calls}`;
  const fps = Math.round(((frames - 1) * 1000) / (last - first));
  return [
    `${fps} fps · ${ms(gapSum / gaps)} ms (≤${ms(gapMax)})`,
    `work ${ms(workSum / frames)} ms (≤${ms(workMax)})`,
    calls,
  ].join('\n');
}

/** Shows the readout in `host` for the stage's `stats`; returns the way to take it away. */
export function attachPerfReadout(host: HTMLElement, stats: FrameStats): () => void {
  const line = document.createElement('p');
  line.className = 'perf';
  line.setAttribute('aria-hidden', 'true');
  host.append(line);

  // Long tasks (Chromium only): how many ended in the last window, and the longest.
  const long: { end: number; duration: number }[] = [];
  let observer: PerformanceObserver | null = null;
  if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        long.push({ end: entry.startTime + entry.duration, duration: entry.duration });
      }
    });
    observer.observe({ type: 'longtask' });
  }

  const update = (): void => {
    const now = performance.now();
    while (long.length > 0 && now - long[0]!.end > PERF_READOUT.windowMs) long.shift();
    let text = `${readStats(stats, now)} · v${APP_VERSION}`;
    if (observer) {
      const worst = long.reduce((m, t) => Math.max(m, t.duration), 0);
      text += `\n${long.length} long tasks${long.length > 0 ? ` (≤${Math.round(worst)} ms)` : ''}`;
    }
    line.textContent = text;
  };
  update();
  const timer = setInterval(update, PERF_READOUT.updateMs);
  return () => {
    clearInterval(timer);
    observer?.disconnect();
    line.remove();
  };
}
