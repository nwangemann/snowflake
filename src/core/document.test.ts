import { describe, expect, it } from 'vitest';
import {
  quantise,
  removalOf,
  replayDocument,
  validateDocument,
  type CutSource,
  type FlakeDocument,
} from './document.ts';
import { historyFromDocument, tryCut } from './history.ts';
import { applyCut, regionArea, sheetRegion } from './paper.ts';
import { foldPlan } from './symmetry.ts';

const sources: CutSource[] = [
  {
    tool: 'scissors',
    closed: false,
    points: [
      [0.31234567, -0.02],
      [0.4123457, 0.1111111],
      [0.5234567, 0.2],
    ],
    keep: 0,
  },
  {
    tool: 'stamp',
    placement: {
      stamp: 'heart',
      x: 0.7012345,
      y: 0.1123456,
      size: 0.1234567,
      stretch: 1.2345678,
      rotation: -0.7654321,
    },
    keep: 0,
  },
  {
    tool: 'pattern',
    spec: {
      motif: 'dots',
      density: 0.4567891,
      angle: 7.1234567,
      patches: [{ shape: 'circle', x: 0.5512345, y: 0.1412345, size: 0.0912345 }],
    },
    keep: 0,
  },
];

describe('document', () => {
  it('quantizing twice changes nothing', () => {
    for (const s of sources) {
      const once = quantise(s);
      expect(quantise(once)).toEqual(once);
    }
  });

  it('quantized values sit on the stored grid', () => {
    const q = quantise(sources[1]!);
    if (q.tool !== 'stamp') throw new Error('stamp expected');
    expect(q.placement.x * 16384).toBe(Math.round(q.placement.x * 16384));
    expect(q.placement.stretch * 256).toBe(Math.round(q.placement.stretch * 256));
    const turns = (q.placement.rotation / (Math.PI * 2)) * 4096;
    expect(Math.abs(turns - Math.round(turns))).toBeLessThan(1e-9);
    expect(q.placement.rotation).toBeGreaterThanOrEqual(0);
  });

  it('replay equals stepwise cutting', () => {
    const doc: FlakeDocument = { version: 1, n: 6, cuts: sources };
    const { plan, papers } = replayDocument(doc);
    expect(papers).toHaveLength(doc.cuts.length + 1);
    let paper = sheetRegion(plan);
    expect(papers[0]).toEqual(paper);
    doc.cuts.forEach((source, i) => {
      const q = quantise(source);
      paper = applyCut(plan, paper, removalOf(q, paper, plan), { keep: q.keep }).paper;
      expect(papers[i + 1]).toEqual(paper);
    });
    expect(regionArea(papers[doc.cuts.length]!)).toBeLessThan(regionArea(papers[0]!));
    expect(replayDocument(doc).papers).toEqual(papers);
    expect(foldPlan(6).n).toBe(plan.n);
  });

  it('a cut that changes nothing stays in the list', () => {
    const miss: CutSource = {
      tool: 'scissors',
      closed: false,
      points: [
        [5, 5],
        [5.1, 5.1],
      ],
      keep: 0,
    };
    const { papers } = replayDocument({ version: 1, n: 6, cuts: [miss] });
    expect(papers).toHaveLength(2);
    expect(papers[1]).toBe(papers[0]);
  });

  it('of a version there is no engine for is refused, and says so when it is replayed', () => {
    const doc: FlakeDocument = { version: 1, n: 6, cuts: sources.map(quantise) };
    expect(validateDocument(doc)).toEqual(doc);
    for (const version of [0, 2, 7, 1.5, NaN, '1', undefined, null, 'toString']) {
      const other = { ...doc, version } as unknown as FlakeDocument;
      expect(validateDocument(other), String(version)).toBeNull();
      const reason = `no engine for version ${String(version)}`;
      expect(() => replayDocument(other), String(version)).toThrow(reason);
      // nor is a cut made on one with another engine than its own
      const open = { ...historyFromDocument(doc), doc: other };
      expect(() => tryCut(open, sources[0]!), String(version)).toThrow(reason);
    }
  });
});
