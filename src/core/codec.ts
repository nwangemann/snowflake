// The share codec: a document as a short text for the link's `#f=` part.
//
// Bytes: [version, n, cut count varint], then per cut a header byte (bits 0–1
// the tool: 0 scissors, 1 stamp, 2 pattern, 3 decoration; bit 2 keep; bit 3
// closed; bits 4–7 unused, always 0) and the tool's fields as integers on the quantizing grid of
// `document.ts`:
// - scissors: point count; the first point as two zigzag varints; then zigzag
//   deltas;
// - stamp: stamp index byte; x, y, size zigzag; stretch varint (1/256);
//   rotation varint (0–4095);
// - pattern: motif index byte; density varint (0–256); angle varint (0–4095);
//   patch count; per patch a shape byte (0 circle, 1 square) and x, y, size
//   zigzag;
// - decoration: style index byte; place index byte; amount varint (0–256);
//   depth varint (1/16384); for a style that stands on a lattice, a lattice
//   index byte; for a row of a stamp, the stamp's index byte, as in a stamp
//   cut; patch count; then the patches as a pattern's.
//
// THE FORMAT ONLY GROWS. Links already sent must open for good, so no code or
// index is renumbered, and no field of an existing kind changes: a new stamp,
// motif, style, place or lattice goes at the end of its list, and a new style
// may carry fields of its own after the depth. The two tool bits are full: a
// fifth tool takes bit 4 as the third bit of its number (4 to 7). A reader that
// meets a code or an index it does not know, or an unused bit that is set,
// refuses the whole link, as one of a newer release.
//
// The version is the engine's that makes the paper (`engine.ts`, ADR 0009), and
// is always the first byte, so any reader can tell a link from a newer release
// from a damaged one. None of the additions above changes it.
//
// The bytes are deflated (`deflate-raw`, prefix `z`) where the platform has a
// CompressionStream, else kept raw (prefix `r`), and written as base64url.
//
// Decoding checks every index and count against `SHARE_LIMITS`, the work of
// replaying the document among them, and returns null on anything malformed
// or too heavy before a single cut is replayed; encoding returns null for a
// document the decoder would refuse.

import {
  QUANT,
  SHARE_LIMITS,
  validateDocument,
  type CutSource,
  type FlakeDocument,
} from './document.ts';
import { isEngineVersion, isNewerVersion } from './engine.ts';
import { DECOR_LATTICES, DECOR_PLACES, DECOR_STYLES, takesLattice, takesStamp } from './decor.ts';
import { FORMAT_LIMITS } from './formatLimits.ts';
import { MOTIFS, type Patch } from './patterns.ts';
import { STAMP_IDS } from './stamps.ts';
import type { SymmetryOrder, Vec2 } from './symmetry.ts';

export const CODEC = {
  /** Text prefixes: deflated, or raw bytes. */
  deflated: 'z',
  raw: 'r',
  /** Tool numbers in the header byte's two low bits (a file format; full, see above). */
  tools: ['scissors', 'stamp', 'pattern', 'decor'] as const,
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

function writePatches(w: Writer, patches: readonly Patch[]): void {
  w.varint(patches.length);
  for (const patch of patches) {
    w.byte(CODEC.shapes.indexOf(patch.shape));
    w.zigzag(lengthSteps(patch.x));
    w.zigzag(lengthSteps(patch.y));
    w.zigzag(lengthSteps(patch.size));
  }
}

/** Thrown at a code this release has no meaning for: the bytes are a later one's. */
class NewerCode extends Error {}

/**
 * The entry of a list for the next byte. The lists only grow, and only at their end, so a code past
 * the end is one a later release added.
 */
function entry<T>(r: Reader, list: readonly T[]): T {
  const found = list[r.byte()];
  if (found === undefined) throw new NewerCode();
  return found;
}

/** `count` patches. */
function readPatches(r: Reader, count: number): Patch[] {
  const patches: Patch[] = [];
  for (let i = 0; i < count; i++) {
    const shape = entry(r, CODEC.shapes);
    const px = r.zigzag();
    const py = r.zigzag();
    const size = r.zigzag();
    patches.push({ shape, x: fromLength(px), y: fromLength(py), size: fromLength(size) });
  }
  return patches;
}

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
      writePatches(w, spec.patches);
      return;
    }
    case 'decor': {
      const spec = s.spec;
      w.byte(DECOR_STYLES.indexOf(spec.style));
      w.byte(DECOR_PLACES.indexOf(spec.where));
      w.varint(ratioSteps(spec.amount));
      w.varint(lengthSteps(spec.depth));
      if (takesLattice(spec.style))
        w.byte(DECOR_LATTICES.indexOf(spec.lattice ?? DECOR_LATTICES[0]));
      if (takesStamp(spec.style)) w.byte(STAMP_IDS.indexOf(spec.stamp ?? STAMP_IDS[0]));
      writePatches(w, spec.patches ?? []);
      return;
    }
  }
}

/**
 * The codec bytes of a quantized document, with no limits: what the name and
 * number are hashed from, for a document of any length.
 */
export function documentBytes(doc: FlakeDocument): Uint8Array {
  const w = new Writer();
  w.byte(doc.version);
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

function readSource(r: Reader, tools: readonly CutSource['tool'][]): unknown {
  const header = r.byte();
  const tool = tools[header & 3];
  // A bit this release never sets, or a kind past the end of its list.
  if (header & ~(3 | CODEC.keepBit | CODEC.closedBit) || tool === undefined) throw new NewerCode();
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
      const stamp = entry(r, STAMP_IDS);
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
      const motif = entry(r, MOTIFS);
      const density = r.varint();
      const angle = r.varint();
      if (density > QUANT.ratio || angle >= QUANT.turn) return null;
      const count = r.varint();
      if (count > SHARE_LIMITS.patches) return null;
      const patches = readPatches(r, count);
      return {
        tool,
        spec: { motif, density: fromRatio(density), angle: fromTurn(angle), patches },
        keep,
      };
    }
    case 'decor': {
      // A style, place or lattice past the end of its list is one a later version added: the
      // link is refused here, before the fields that follow are read as something they are not.
      const style = entry(r, DECOR_STYLES);
      const where = entry(r, DECOR_PLACES);
      const amount = r.varint();
      const depth = r.varint();
      if (amount > QUANT.ratio) return null;
      let lattice: (typeof DECOR_LATTICES)[number] | undefined;
      if (takesLattice(style)) {
        lattice = entry(r, DECOR_LATTICES);
      }
      // A stamp past the end of the list is one a later version added: refused, as above.
      let unit: (typeof STAMP_IDS)[number] | undefined;
      if (takesStamp(style)) {
        unit = entry(r, STAMP_IDS);
      }
      const count = r.varint();
      if (count > FORMAT_LIMITS.decorPatches[1]) return null;
      const patches = readPatches(r, count);
      return {
        tool,
        spec: {
          style,
          where,
          amount: fromRatio(amount),
          depth: fromLength(depth),
          ...(lattice === undefined ? {} : { lattice }),
          ...(unit === undefined ? {} : { stamp: unit }),
          patches,
        },
        keep,
      };
    }
    default:
      return null;
  }
}

/**
 * What reading a link came to: its document, or why there is none. `bad` is a link that is
 * malformed or past a limit on its size; `newer` is one of a version this release has no engine
 * for yet, whatever follows its first byte, or one that uses a tool, stamp, motif, style or other
 * code past the end of this release's lists; `heavy` is a well-formed one that holds more
 * decorations or more work than a link may (`SHARE_LIMITS.decorations`, `.work`).
 */
export type Decoded =
  { doc: FlakeDocument; refused: null } | { doc: null; refused: 'bad' | 'heavy' | 'newer' };

const BAD: Decoded = { doc: null, refused: 'bad' };
const NEWER: Decoded = { doc: null, refused: 'newer' };

/** The share limits without the two on work: what tells a heavy link from a bad one. */
const SIZE_LIMITS = { ...SHARE_LIMITS, decorations: Infinity, work: Infinity };

/** `decodeBytes`, saying why when there is no document. */
function readBytes(bytes: Uint8Array, tools: readonly CutSource['tool'][]): Decoded {
  if (bytes.length > MAX_BYTES) return BAD;
  try {
    const r = new Reader(bytes);
    const version = r.byte();
    if (!isEngineVersion(version)) return isNewerVersion(version) ? NEWER : BAD;
    const n = r.byte() as SymmetryOrder;
    const count = r.varint();
    if (count > SHARE_LIMITS.cuts) return BAD;
    const cuts: unknown[] = [];
    for (let i = 0; i < count; i++) {
      const source = readSource(r, tools);
      if (source === null) return BAD;
      cuts.push(source);
    }
    if (!r.done) return BAD;
    const doc = validateDocument({ version, n, cuts }, SHARE_LIMITS);
    if (doc) return { doc, refused: null };
    // Sound in every other way, so it is the work that is too much. Nothing has been replayed.
    return validateDocument({ version, n, cuts }, SIZE_LIMITS)
      ? { doc: null, refused: 'heavy' }
      : BAD;
  } catch (error) {
    return error instanceof NewerCode ? NEWER : BAD;
  }
}

/**
 * A document from its codec bytes, or null on anything malformed or past the limits. `tools` is
 * the list of tools the reader knows, by code: a page from before a tool was added knows a
 * shorter list, and refuses a link that uses a code past its end.
 */
export function decodeBytes(
  bytes: Uint8Array,
  tools: readonly CutSource['tool'][] = CODEC.tools,
): FlakeDocument | null {
  return readBytes(bytes, tools).doc;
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

/**
 * A document from link text, or why there is none: the text is malformed in some way (`bad`),
 * a newer release made it (`newer`), or it is sound and holds more work than a link may (`heavy`).
 */
export async function decodeLink(text: string): Promise<Decoded> {
  const body = fromBase64url(text.slice(1));
  if (!body) return BAD;
  if (text.startsWith(CODEC.raw)) return readBytes(body, CODEC.tools);
  if (text.startsWith(CODEC.deflated) && canCompress()) {
    const bytes = await inflate(body);
    return bytes ? readBytes(bytes, CODEC.tools) : BAD;
  }
  return BAD;
}

/** A document from link text, or null when the text is malformed or holds too much. */
export async function decode(text: string): Promise<FlakeDocument | null> {
  return (await decodeLink(text)).doc;
}
