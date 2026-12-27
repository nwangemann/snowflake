// The card's late part: what shows only once a flake is open or its page is printed. It is a chunk
// of its own behind the one dynamic import in `lateCard.ts`, so a module of the first load may
// import from here, or from the modules named here, types only.

export { GrowthDots } from './GrowthDots.tsx';
export { InitialsField } from './InitialsField.tsx';
export { PrintTemplate } from './PrintTemplate.tsx';
export { TryBorder } from './TryBorder.tsx';
