// Decorate's late part: the Decorate and pattern tools with what they draw and their options. It is
// a chunk of its own behind the one dynamic import in `tools/lateDecorate.ts`, so a module of the
// first load may import from here, or from the modules named here, types only.

export { DecorateOptions } from './DecorateOptions.tsx';
export { DecorSliders } from './DecorSliders.tsx';
export { PatternOptions } from './PatternOptions.tsx';
export { DecorOverlay } from './tools/decorOverlay.ts';
export { createDecorate } from './tools/decorate.ts';
export { createPattern } from './tools/pattern.ts';
export { PatternOverlay } from './tools/patternOverlay.ts';
