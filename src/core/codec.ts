// The share codec: a document as a short text for the link's `#f=` part.
//
// Bytes: [version 1, n, cut count varint], then per cut a header byte (bits
// 0–1 the tool: 0 scissors, 1 stamp, 2 pattern; bit 2 keep; bit 3 closed) and
// the tool's fields as integers on the quantising grid of `document.ts`:
// - scissors: point count; the first point as two zigzag varints; then zigzag
//   deltas;
// - stamp: stamp index byte; x, y, size zigzag; stretch varint (1/256);
//   rotation varint (0–4095);
// - pattern: motif index byte; density varint (0–256); angle varint (0–4095);
//   patch count; per patch a shape byte (0 circle, 1 square) and x, y, size
//   zigzag.
// The bytes are deflated (`deflate-raw`, prefix `z`) where the platform has a
// CompressionStream, else kept raw (prefix `r`), and written as base64url.
//
// Decoding checks every index and count against `SHARE_LIMITS` and returns
// null on anything malformed; encoding returns null for a document the
// decoder would refuse.

import {
  QUANT,
  SHARE_LIMITS,
  validateDocument,
  type CutSource,
  type FlakeDocument,
} from './document.ts';
import { MOTIFS, type Patch } from './patterns.ts';
import { STAMP_IDS } from './stamps.ts';
import type { SymmetryOrder, Vec2 } from './symmetry.ts';

export const CODEC = {
  version: 1,
  /** Text prefixes: deflated, or raw bytes. */
  deflated: 'z',
  raw: 'r',
  /** Tool numbers in the header byte's two low bits. */
  tools: ['scissors', 'stamp', 'pattern'] as const,
  /** Patch shapes by their byte (a file format: append only). */
  shapes: ['circle', 'square'] as const,
  keepBit: 4,
  closedBit: 8,
  /** Longest varint read: five bytes, 35 bits. */
  varintBytes: 5,
} as const;

const TAU = Math.PI * 2;

/**
 * The largest byte count a document within the limits can take: the cap on
 * what a deflated link may inflate to.
 */
export const MAX_BYTES =
  3 +
  CODEC.varintBytes +
  SHARE_LIMITS.cuts * (1 + CODEC.varintBytes + SHARE_LIMITS.points * 2 * CODEC.varintBytes);

// ---- bytes ----

class Writer {
  readonly bytes: number[] = [];
  byte(v: number): void {
    this.bytes.push(v);
  }
  varint(v: number): void {
    while (v >= 128) {
      this.bytes.push((v % 128) + 128);
      v = Math.floor(v / 128);
    }
    this.bytes.push(v);
  }
  zigzag(v: number): void {
    this.varint(v >= 0 ? v * 2 : -v * 2 - 1);
  }
}

class Reader {
  private at = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
  get done(): boolean {
    return this.at === this.bytes.length;
  }
  byte(): number {
    if (this.at >= this.bytes.length) throw new RangeError('short');
    return this.bytes[this.at++]!;
  }
  varint(): number {
    let value = 0;
    let scale = 1;
    for (let i = 0; i < CODEC.varintBytes; i++) {
      const b = this.byte();
      value += (b & 127) * scale;
      if (b < 128) return value;
      scale *= 128;
    }
    throw new RangeError('long varint');
  }
  zigzag(): number {
    const z = this.varint();
    return z % 2 === 0 ? z / 2 : -(z + 1) / 2;
  }
}

const lengthSteps = (v: number): number => Math.round(v * QUANT.length);
const turnSteps = (v: number): number => Math.round((v / TAU) * QUANT.turn) % QUANT.turn;
const ratioSteps = (v: number): number => Math.round(v * QUANT.ratio);
const fromLength = (steps: number): number => steps / QUANT.length + 0;
const fromTurn = (steps: number): number => (steps / QUANT.turn) * TAU;
const fromRatio = (steps: number): number => steps / QUANT.ratio + 0;

function writeSource(w: Writer, s: CutSource): void {
  const tool = CODEC.tools.indexOf(s.tool);
  const closed = s.tool === 'scissors' && s.closed ? CODEC.closedBit : 0;
  w.byte(tool | (s.keep ? CODEC.keepBit : 0) | closed);
  switch (s.tool) {
    case 'scissors': {
      w.varint(s.points.length);
      let px = 0;
      let py = 0;
      for (const [x, y] of s.points) {
        const sx = lengthSteps(x);
        const sy = lengthSteps(y);
        w.zigzag(sx - px);
        w.zigzag(sy - py);
        px = sx;
        py = sy;
      }
      return;
    }
    case 'stamp': {
      const p = s.placement;
      w.byte(STAMP_IDS.indexOf(p.stamp));
      w.zigzag(lengthSteps(p.x));
      w.zigzag(lengthSteps(p.y));
      w.zigzag(lengthSteps(p.size));
      w.varint(ratioSteps(p.stretch));
      w.varint(turnSteps(p.rotation));
      return;
    }
    case 'pattern': {
      const spec = s.spec;
      w.byte(MOTIFS.indexOf(spec.motif));
      w.varint(ratioSteps(spec.density));
      w.varint(turnSteps(spec.angle));
      w.varint(spec.patches.length);
      for (const patch of spec.patches) {
        w.byte(CODEC.shapes.indexOf(patch.shape));
        w.zigzag(lengthSteps(patch.x));
        w.zigzag(lengthSteps(patch.y));
        w.zigzag(lengthSteps(patch.size));
      }
      return;
    }
  }
}

/**
 * The codec bytes of a quantised document, with no limits: what the name and
 * number are hashed from, for a document of any length.
 */
export function documentBytes(doc: FlakeDocument): Uint8Array {
  const w = new Writer();
  w.byte(CODEC.version);
  w.byte(doc.n);
  w.varint(doc.cuts.length);
  for (const s of doc.cuts) writeSource(w, s);
  return Uint8Array.from(w.bytes);
}

/** The codec bytes of a document, or null when it is malformed or past the share limits. */
export function encodeBytes(doc: FlakeDocument): Uint8Array | null {
  const valid = validateDocument(doc, SHARE_LIMITS);
  return valid ? documentBytes(valid) : null;
}

function readSource(r: Reader): unknown {
  const header = r.byte();
  if (header & ~(3 | CODEC.keepBit | CODEC.closedBit)) return null;
  const tool = CODEC.tools[header & 3];
  const keep = header & CODEC.keepBit ? 1 : 0;
  const closed = (header & CODEC.closedBit) !== 0;
  if (tool !== 'scissors' && closed) return null;
  switch (tool) {
    case 'scissors': {
      const count = r.varint();
      if (count > SHARE_LIMITS.points) return null;
      const points: Vec2[] = [];
      let x = 0;
      let y = 0;
      for (let i = 0; i < count; i++) {
        x += r.zigzag();
        y += r.zigzag();
        points.push([fromLength(x), fromLength(y)]);
      }
      return { tool, closed, points, keep };
    }
    case 'stamp': {
      const stamp = STAMP_IDS[r.byte()];
      const x = r.zigzag();
      const y = r.zigzag();
      const size = r.zigzag();
      const stretch = r.varint();
      const rotation = r.varint();
      if (rotation >= QUANT.turn) return null;
      return {
        tool,
        placement: {
          stamp,
          x: fromLength(x),
          y: fromLength(y),
          size: fromLength(size),
          stretch: fromRatio(stretch),
          rotation: fromTurn(rotation),
        },
        keep,
      };
    }
    case 'pattern': {
      const motif = MOTIFS[r.byte()];
      const density = r.varint();
      const angle = r.varint();
      if (density > QUANT.ratio || angle >= QUANT.turn) return null;
      const count = r.varint();
      if (count > SHARE_LIMITS.patches) return null;
      const patches: { shape: Patch['shape'] | undefined; x: number; y: number; size: number }[] =
        [];
      for (let i = 0; i < count; i++) {
        const shape = CODEC.shapes[r.byte()];
        const px = r.zigzag();
        const py = r.zigzag();
        const size = r.zigzag();
        patches.push({ shape, x: fromLength(px), y: fromLength(py), size: fromLength(size) });
      }
      return {
        tool,
        spec: { motif, density: fromRatio(density), angle: fromTurn(angle), patches },
        keep,
      };
    }
    default:
      return null;
  }
}

/** A document from its codec bytes, or null on anything malformed or past the limits. */
export function decodeBytes(bytes: Uint8Array): FlakeDocument | null {
  if (bytes.length > MAX_BYTES) return null;
  try {
    const r = new Reader(bytes);
    if (r.byte() !== CODEC.version) return null;
    const n = r.byte() as SymmetryOrder;
    const count = r.varint();
    if (count > SHARE_LIMITS.cuts) return null;
    const cuts: unknown[] = [];
    for (let i = 0; i < count; i++) {
      const source = readSource(r);
      if (source === null) return null;
      cuts.push(source);
    }
    if (!r.done) return null;
    return validateDocument({ version: 1, n, cuts }, SHARE_LIMITS);
  } catch {
    return null;
  }
}

// ---- text ----

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Bytes as unpadded base64url. */
export function toBase64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const chunk = (a << 16) | (b << 8) | c;
    const chars = i + 2 < bytes.length ? 4 : i + 1 < bytes.length ? 3 : 2;
    for (let k = 0; k < chars; k++) out += ALPHABET[(chunk >> (18 - k * 6)) & 63];
  }
  return out;
}

/** Unpadded base64url as bytes, or null on a character or length base64url does not have. */
export function fromBase64url(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const ch of text) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return null;
    value = ((value << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (value >> bits) & 255;
    }
  }
  return out;
}

const canCompress = (): boolean =>
  typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Inflates, giving up (null) on bad data or past `MAX_BYTES`. */
async function inflate(bytes: Uint8Array): Promise<Uint8Array | null> {
  const reader = new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BYTES) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/**
 * A document as link text (the part after `#f=`), deflated unless `compress`
 * is false or the platform cannot; null when the document is malformed or past
 * the share limits.
 */
export async function encode(
  doc: FlakeDocument,
  options: { compress?: boolean } = {},
): Promise<string | null> {
  const bytes = encodeBytes(doc);
  if (!bytes) return null;
  if (options.compress !== false && canCompress()) {
    return CODEC.deflated + toBase64url(await deflate(bytes));
  }
  return CODEC.raw + toBase64url(bytes);
}

/** A document from link text, or null when the text is malformed in any way. */
export async function decode(text: string): Promise<FlakeDocument | null> {
  const body = fromBase64url(text.slice(1));
  if (!body) return null;
  if (text.startsWith(CODEC.raw)) return decodeBytes(body);
  if (text.startsWith(CODEC.deflated) && canCompress()) {
    const bytes = await inflate(body);
    return bytes ? decodeBytes(bytes) : null;
  }
  return null;
}
