// Whether the device asks for reduced motion: the one place the interface asks it. The query is made
// once and read live, since the stage asks every frame while the open flake turns.

const query = window.matchMedia('(prefers-reduced-motion: reduce)');

export const reducedMotion = (): boolean => query.matches;
