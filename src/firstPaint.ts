// What a first visit shows before the app's script has arrived: the folded paper and the opening
// words, drawn where the app will draw them. The build puts this file, bundled alone, straight
// into the page (`firstPaint` in vite.config.ts), so the paper's place comes from the stage's own fit.
// It shows only to a browser that has cut nothing here and was not sent a link; the app takes over
// in place: its words replace these as they arrive, and this paper goes once the stage has drawn its own.
import { wedgeOutline } from './core/symmetry.ts';
import { colors, arrivalType, nameType } from './design/tokens.ts';
import { MARKS } from './marks.ts';
import { BARS, DESKTOP_MIN_WIDTH, DOCK, LANDSCAPE_PHONE_MAX_HEIGHT } from './scene/layout.ts';
import { barInsets, fitView, paperToScreen, type Insets, type WedgePlan } from './scene/view.ts';
import { INTRO_SEEN_KEY, LINK_KEY } from './state/constants.ts';
import { ARRIVAL } from './ui/constants.ts';

/** The sheet a first visit opens on. */
const FIRST_ORDER = 6;
/** Frames the stage's own paper is given to reach the screen before this one goes. */
const HANDOVER_FRAMES = 2;

const SVG = 'http://www.w3.org/2000/svg';

/** The words' place and type: the dock's and the opening words' rules in src/index.css. */
const STYLE = `
.first{position:fixed;inset:0;z-index:1;pointer-events:none;color:${colors.ink};font-family:system-ui,sans-serif;
--sl:env(safe-area-inset-left,0px);--sb:env(safe-area-inset-bottom,0px)}
.first svg{position:absolute;inset:0;width:100%;height:100%}
.first i{position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;
padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) var(--sb) var(--sl)}
.first div{position:absolute;box-sizing:border-box;left:calc(var(--sl) + ${DOCK.gap}px);
bottom:calc(${BARS.bottom + BARS.options + DOCK.gap}px + var(--sb));max-width:calc(50vw - 52px);padding-left:8px}
.first h1{margin:0 0 4px;font-family:${nameType.family};font-size:min(${arrivalType.namePx}px,6.2vw);
font-weight:${nameType.weight};line-height:1.15}
.first p{margin:0;font-size:${arrivalType.linePx / 16}rem;line-height:1.35;text-wrap:pretty}
.first[data-words] div{display:none}
@media (min-width:600px){.first div{max-width:min(20rem,30vw)}}
@media (min-width:${DESKTOP_MIN_WIDTH}px) and (min-height:${LANDSCAPE_PHONE_MAX_HEIGHT}px){.first div{
left:calc(var(--sl) + ${BARS.leftRail + 8}px);bottom:calc(16px + var(--sb));padding:0 0 16px 16px}
.first h1{margin-bottom:8px;font-size:${arrivalType.nameWidePx}px}.first p{font-size:${arrivalType.lineWidePx / 16}rem}}
@media (max-height:${LANDSCAPE_PHONE_MAX_HEIGHT - 1}px){.first div{
left:calc(var(--sl) + ${BARS.leftRail + 8}px);bottom:calc(${DOCK.gap}px + var(--sb))}}
`;

const px = (value: string): number => Number.parseFloat(value) || 0;

/** True for a browser the opening screen is for: nothing cut here yet, and no link in the address. */
function isFirstVisit(): boolean {
  try {
    return localStorage.getItem(INTRO_SEEN_KEY) === null && !location.hash.startsWith(LINK_KEY);
  } catch {
    return false;
  }
}

function show(host: HTMLElement): void {
  const style = document.createElement('style');
  style.textContent = STYLE;
  const probe = document.createElement('i');
  const svg = document.createElementNS(SVG, 'svg');
  const paper = svg.appendChild(document.createElementNS(SVG, 'polygon'));
  paper.setAttribute('fill', colors.paper);
  const words = document.createElement('div');
  words.setAttribute('aria-hidden', 'true');
  words.appendChild(document.createElement('h1')).textContent = ARRIVAL.name;
  words.appendChild(document.createElement('p')).textContent = ARRIVAL.line;
  host.append(style, probe, svg, words);
  host.className = 'first';

  const plan: WedgePlan = { omega: Math.PI / FIRST_ORDER, wedge: wedgeOutline(FIRST_ORDER) };
  const place = (): void => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    const pad = getComputedStyle(probe);
    const safe: Insets = {
      top: px(pad.paddingTop),
      right: px(pad.paddingRight),
      bottom: px(pad.paddingBottom),
      left: px(pad.paddingLeft),
    };
    const { frame, view } = fitView(plan, width, height, barInsets(width, height, safe));
    paper.setAttribute(
      'points',
      plan.wedge.map((p) => paperToScreen(frame, view, p).join(',')).join(' '),
    );
  };
  place();
  window.addEventListener('resize', place);

  // The app's own words are in the page: these go in the same frame.
  const root = document.getElementById('root');
  const watch = new MutationObserver(() => {
    if (!root?.querySelector('.arrival')) return;
    host.setAttribute('data-words', 'app');
    watch.disconnect();
  });
  if (root) watch.observe(root, { childList: true, subtree: true });

  // The stage has drawn its paper: once that frame is on the screen, this one goes.
  const leave = (frames: number): void => {
    if (frames > 0) {
      requestAnimationFrame(() => leave(frames - 1));
      return;
    }
    watch.disconnect();
    window.removeEventListener('resize', place);
    host.remove();
  };
  new PerformanceObserver((list, observer) => {
    if (!list.getEntries().some((entry) => entry.name === MARKS.paper)) return;
    observer.disconnect();
    leave(HANDOVER_FRAMES);
  }).observe({ type: 'mark', buffered: true });
}

const host = document.getElementById('first');
if (host && isFirstVisit()) show(host);
