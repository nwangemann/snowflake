// The paper's meshes: the cut wedge drawn as every layer of the folded stack.
//
// The wedge's region becomes two geometries, built once per paper: the faces
// (rings grouped into outlines with their holes, triangulated with earcut, at
// z = 0 with normals +z) and the walls (a thin quad on every cut edge, facing
// out of the paper, so cut edges have thickness). Ring edges that lie on the
// fold edges A and B are hinges, where the paper carries on into the mirrored
// neighbour, so they get no wall. Each is drawn by an
// InstancedMesh with one instance per layer, placed by `layerMatrix`; changing
// the fold only rewrites the instance matrices.

import earcut from 'earcut';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  FrontSide,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  RedFormat,
  RepeatWrapping,
} from 'three';
import { toRings, type Region } from '../core/paper.ts';
import { layerMatrix, type FoldPlan, type Vec2 } from '../core/symmetry.ts';
import { colors } from '../design/tokens.ts';
import { HINGE_TOLERANCE, MAX_LAYERS, PAPER_MATERIAL, THICKNESS } from './layout.ts';

/** One outline with the holes inside it. */
export interface RingGroup {
  outer: Vec2[];
  holes: Vec2[][];
}

/** Twice the signed area of a ring: positive when counter-clockwise (y up). */
function signedArea2(ring: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j]![0] - ring[i]![0]) * (ring[j]![1] + ring[i]![1]);
  }
  return sum;
}

function inside(ring: readonly Vec2[], p: Vec2): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * Groups a region's rings into outlines (counter-clockwise) and the holes
 * (clockwise) each one contains: a hole goes to the smallest outline around it.
 */
export function groupRings(rings: readonly Vec2[][]): RingGroup[] {
  const outers: { group: RingGroup; area: number }[] = [];
  const holes: Vec2[][] = [];
  for (const ring of rings) {
    if (ring.length < 3) continue;
    const a = signedArea2(ring);
    if (a > 0) outers.push({ group: { outer: ring, holes: [] }, area: a });
    else if (a < 0) holes.push(ring);
  }
  const bySize = outers.toSorted((p, q) => p.area - q.area);
  for (const hole of holes) {
    // A hole may touch its outline at a vertex; test the middle of an edge instead.
    const probe: Vec2 = [(hole[0]![0] + hole[1]![0]) / 2, (hole[0]![1] + hole[1]![1]) / 2];
    const owner = bySize.find((o) => inside(o.group.outer, probe));
    owner?.group.holes.push(hole);
  }
  return outers.map((o) => o.group);
}

/** The paper's top face at z = 0: triangulated outlines with holes, normals +z, uv = xy. */
export function faceGeometry(region: Region): BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  for (const group of groupRings(toRings(region))) {
    const base = positions.length / 3;
    const flat: number[] = [];
    const holeStarts: number[] = [];
    for (const ring of [group.outer, ...group.holes]) {
      if (ring !== group.outer) holeStarts.push(flat.length / 2);
      for (const [x, y] of ring) flat.push(x, y);
    }
    for (const t of earcut(flat, holeStarts)) index.push(base + t);
    for (let i = 0; i < flat.length; i += 2) positions.push(flat[i]!, flat[i + 1]!, 0);
  }
  const count = positions.length / 3;
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  for (let v = 0; v < count; v++) {
    normals[v * 3 + 2] = 1;
    uvs[v * 2] = positions[v * 3]!;
    uvs[v * 2 + 1] = positions[v * 3 + 1]!;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * True when the segment p–q lies along a fold edge: edge A (the x axis) or edge B
 * (the ray at angle omega), within HINGE_TOLERANCE of the line at both ends.
 */
export function onFoldEdge(p: Vec2, q: Vec2, omega: number): boolean {
  const s = Math.sin(omega);
  const c = Math.cos(omega);
  const offB = (v: Vec2): number => Math.abs(c * v[1] - s * v[0]);
  const onA = Math.abs(p[1]) <= HINGE_TOLERANCE && Math.abs(q[1]) <= HINGE_TOLERANCE;
  const onB = offB(p) <= HINGE_TOLERANCE && offB(q) <= HINGE_TOLERANCE;
  return onA || onB;
}

/**
 * The cut edges: a quad on every ring edge from −h to +h (h = wallHalfHeight ·
 * THICKNESS), facing out of the paper, except along the fold edges (wedge angle
 * `omega`), which are hinges. Outlines run counter-clockwise and holes clockwise,
 * so the paper is always on an edge's left and outward is its right.
 */
export function wallGeometry(region: Region, omega: number): BufferGeometry {
  const h = PAPER_MATERIAL.wallHalfHeight * THICKNESS;
  const positions: number[] = [];
  const normals: number[] = [];
  const index: number[] = [];
  for (const ring of toRings(region)) {
    for (let i = 0; i < ring.length; i++) {
      const [px, py] = ring[i]!;
      const [qx, qy] = ring[(i + 1) % ring.length]!;
      const length = Math.hypot(qx - px, qy - py);
      if (length === 0 || onFoldEdge(ring[i]!, ring[(i + 1) % ring.length]!, omega)) continue;
      const nx = (qy - py) / length;
      const ny = -(qx - px) / length;
      const v = positions.length / 3;
      positions.push(px, py, -h, qx, qy, -h, qx, qy, h, px, py, h);
      for (let k = 0; k < 4; k++) normals.push(nx, ny, 0);
      index.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

/** A small seeded generator (mulberry32), so the fibre is the same on every visit. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Grey noise for the fibre bump map, tiling. */
function fibreTexture(): DataTexture {
  const size = PAPER_MATERIAL.noiseSize;
  const random = seeded(PAPER_MATERIAL.noiseSeed);
  const data = new Uint8Array(size * size);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(random() * 256);
  const texture = new DataTexture(data, size, size, RedFormat);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** The paper's two instanced meshes and their materials; geometry is swapped per paper. */
export class PaperMesh {
  readonly faces: InstancedMesh;
  readonly walls: InstancedMesh;
  private readonly fibre = fibreTexture();
  private readonly matrix = new Matrix4();

  constructor() {
    const faceMaterial = new MeshStandardMaterial({
      color: new Color(colors.paper),
      roughness: PAPER_MATERIAL.roughness,
      metalness: PAPER_MATERIAL.metalness,
      bumpMap: this.fibre,
      bumpScale: PAPER_MATERIAL.bumpScale,
      side: DoubleSide,
    });
    const wallMaterial = new MeshStandardMaterial({
      color: new Color(colors.paper),
      roughness: PAPER_MATERIAL.roughness,
      metalness: PAPER_MATERIAL.metalness,
      emissive: new Color(colors.paperEdge),
      emissiveIntensity: PAPER_MATERIAL.edgeEmissive,
      side: FrontSide,
    });
    this.faces = new InstancedMesh(new BufferGeometry(), faceMaterial, MAX_LAYERS);
    this.walls = new InstancedMesh(new BufferGeometry(), wallMaterial, MAX_LAYERS);
  }

  /** Replaces the geometry with a new paper, and draws as many instances as the plan has layers. */
  setPaper(region: Region, plan: FoldPlan): void {
    this.faces.count = plan.layers;
    this.walls.count = plan.layers;
    this.faces.geometry.dispose();
    this.walls.geometry.dispose();
    this.faces.geometry = faceGeometry(region);
    this.walls.geometry = wallGeometry(region, plan.omega);
  }

  /** Places every layer for fold angles `thetas` (π folded, 0 open). */
  setFold(plan: FoldPlan, thetas: readonly number[]): void {
    for (let k = 0; k < plan.layers; k++) {
      this.matrix.fromArray(layerMatrix(plan, k, thetas, THICKNESS));
      this.faces.setMatrixAt(k, this.matrix);
      this.walls.setMatrixAt(k, this.matrix);
    }
    this.faces.instanceMatrix.needsUpdate = true;
    this.walls.instanceMatrix.needsUpdate = true;
    this.faces.computeBoundingSphere();
    this.walls.computeBoundingSphere();
  }

  dispose(): void {
    for (const mesh of [this.faces, this.walls]) {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
      mesh.dispose();
    }
    this.fibre.dispose();
  }
}
