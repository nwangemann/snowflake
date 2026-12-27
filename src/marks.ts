// Moments of a page load, as User Timing marks: a load script or the browser's own tools read them
// (`performance.getEntriesByType('mark')`). Each is set once and costs nothing to leave in.

/** The moments marked, in the order they come. */
export const MARKS = {
  /** The app's script has been read and begins to run. */
  script: 'snow:script',
  /** React has been handed the app. */
  mount: 'snow:mount',
  /** The stage exists: the renderer is made and its shaders are asked for. */
  stage: 'snow:stage',
  /** The first frame with the paper in it has been drawn. */
  paper: 'snow:paper',
} as const;

const set = new Set<string>();

/** Marks a moment, the first time only. */
export function markOnce(name: (typeof MARKS)[keyof typeof MARKS]): void {
  if (set.has(name)) return;
  set.add(name);
  performance.mark(name);
}
