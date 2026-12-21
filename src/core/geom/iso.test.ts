import { describe, expect, it } from 'vitest';
import {
  apply,
  compose,
  det,
  identity,
  isIsometry,
  isoEquals,
  reflectAcross,
  rotateAbout,
} from './iso.ts';
import { lineAt } from './line.ts';
import type { Iso2 } from './types.ts';

const SIXTH = (2 * Math.PI) / 6;
const TOL = 1e-12;

describe('iso', () => {
  it('reflecting twice across the same line is the identity', () => {
    const r = reflectAcross(lineAt([0.3, -0.7], 30));
    expect(isoEquals(compose(r, r), identity(), TOL)).toBe(true);
  });

  it('six rotations by a sixth of a turn are the identity', () => {
    const step = rotateAbout([0, 0], SIXTH);
    let m: Iso2 = identity();
    for (let i = 0; i < 6; i++) m = compose(step, m);
    expect(isoEquals(m, identity(), TOL)).toBe(true);
    expect(isIsometry(m)).toBe(true);
  });

  it('a rotation keeps orientation and a reflection mirrors it', () => {
    expect(det(rotateAbout([1, 2], SIXTH))).toBeCloseTo(1, 12);
    expect(det(reflectAcross(lineAt([0, 0], 0)))).toBeCloseTo(-1, 12);
  });

  it('a reflection fixes points on its line', () => {
    const line = lineAt([0, 0], 30);
    const p = apply(reflectAcross(line), [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)]);
    expect(p[0]).toBeCloseTo(Math.cos(Math.PI / 6), 12);
    expect(p[1]).toBeCloseTo(Math.sin(Math.PI / 6), 12);
  });
});
