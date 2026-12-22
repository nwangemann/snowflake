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
//
// The paper is a matte sheet with a fibre bump: a generated, tiling height map of
// soft cloudy noise and short fibres, mipmapped so it does not shimmer as the flake
// turns. Its uv is the wedge's own xy, so every layer shows the same fibre at the
// same point of the wedge: the open flake's back view (an upright mirror line) is
// the same picture as its front. Paper is a fraction of a pixel thick on screen,
// so the walls' far edges are pushed out across the screen by EDGE.widthPx: every
// cut edge shows as a thin bright band of the wall's light, the paper's thickness,
// whether the flake is face-on or turned.

import earcut from 'earcut';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  FrontSide,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  MeshStandardMaterial,
  RedFormat,
  RepeatWrapping,
  Vector2,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three';
import { toRings, type Region } from '../core/paper.ts';
import { layerMatrixInto, type FoldPlan, type Vec2 } from '../core/symmetry.ts';
import { colors } from '../design/tokens.ts';
import { EDGE, FIBRE, HINGE_TOLERANCE, MAX_LAYERS, PAPER_MATERIAL, THICKNESS } from './layout.ts';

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
 * so the paper is always on an edge's left and outward is its right. Each corner
 * also carries `spread`, the mean of the outward normals of the two ring edges that
 * meet there (its own normal beside a hinge): the direction the edge band is pushed,
 * so neighbouring walls, and mirrored walls across a fold, stay joined at their corners.
 */
export function wallGeometry(region: Region, omega: number): BufferGeometry {
  const h = PAPER_MATERIAL.wallHalfHeight * THICKNESS;
  const positions: number[] = [];
  const normals: number[] = [];
  const spreads: number[] = [];
  const index: number[] = [];
  for (const ring of toRings(region)) {
    const count = ring.length;
    // The outward normal of edge i (from point i to point i + 1); zero for a point edge.
    const out = ring.map((p, i): Vec2 => {
      const q = ring[(i + 1) % count]!;
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return length === 0 ? [0, 0] : [(q[1] - p[1]) / length, -(q[0] - p[0]) / length];
    });
    const hinge = ring.map((p, i) => onFoldEdge(p, ring[(i + 1) % count]!, omega));
    // The band's direction where edge i meets edge k: the mean of their normals, or edge i's
    // own normal when k is a hinge (its mirrored neighbour carries on across the fold).
    const join = (i: number, k: number): Vec2 => {
      const n = out[i]!;
      if (hinge[k]) return n;
      const m = out[k]!;
      const x = n[0] + m[0];
      const y = n[1] + m[1];
      const length = Math.hypot(x, y);
      return length < 1e-9 ? n : [x / length, y / length];
    };
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const [nx, ny] = out[i]!;
      if ((nx === 0 && ny === 0) || hinge[i]) continue;
      const [px, py] = ring[i]!;
      const [qx, qy] = ring[j]!;
      const v = positions.length / 3;
      positions.push(px, py, -h, qx, qy, -h, qx, qy, h, px, py, h);
      for (let k = 0; k < 4; k++) normals.push(nx, ny, 0);
      const [sx, sy] = join(i, (i + count - 1) % count);
      const [tx, ty] = join(i, j);
      spreads.push(sx, sy, 0, tx, ty, 0, tx, ty, 0, sx, sy, 0);
      index.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('spread', new BufferAttribute(new Float32Array(spreads), 3));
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

/** Smoothstep on [0, 1]. */
function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Smooth value noise on a `size`² torus with lattice period `cell` texels: tiles seamlessly. */
function valueNoise(size: number, cell: number, random: () => number): Float32Array {
  const n = size / cell;
  const lattice = Float32Array.from({ length: n * n }, () => random());
  const at = (i: number, j: number): number => lattice[((j + n) % n) * n + ((i + n) % n)]!;
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const gy = y / cell;
    const j = Math.floor(gy);
    const fy = smooth(gy - j);
    for (let x = 0; x < size; x++) {
      const gx = x / cell;
      const i = Math.floor(gx);
      const fx = smooth(gx - i);
      const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
      const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
      out[y * size + x] = top + (bottom - top) * fy;
    }
  }
  return out;
}

/**
 * The fibre height map: octaves of smooth noise (the cloudy formation of paper) and short
 * soft fibres at random angles, wrapped so the texture tiles, scaled to the full byte range.
 */
export function fibreHeights(): Uint8Array {
  const size = FIBRE.size;
  const random = seeded(FIBRE.seed);
  const height = new Float32Array(size * size);
  for (const [cell, weight] of FIBRE.octaves) {
    const layer = valueNoise(size, cell, random);
    for (let i = 0; i < height.length; i++) height[i]! += layer[i]! * weight;
  }
  for (let f = 0; f < FIBRE.fibres; f++) {
    const x0 = random() * size;
    const y0 = random() * size;
    const angle = random() * Math.PI;
    const length = FIBRE.fibreLength[0] + random() * (FIBRE.fibreLength[1] - FIBRE.fibreLength[0]);
    const sign = random() < 0.5 ? -1 : 1;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    for (let s = 0; s <= length; s += 0.5) {
      // Each fibre is strongest in its middle and fades toward its ends.
      const along = 1 - Math.abs((2 * s) / length - 1);
      const x = Math.round(x0 + dx * s);
      const y = Math.round(y0 + dy * s);
      const i = (((y % size) + size) % size) * size + (((x % size) + size) % size);
      height[i]! += sign * FIBRE.fibreWeight * along * 0.5;
    }
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of height) {
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  const data = new Uint8Array(size * size);
  for (let i = 0; i < data.length; i++) data[i] = Math.round((255 * (height[i]! - lo)) / (hi - lo));
  return data;
}

/** The fibre bump map: tiling, `FIBRE.repeat` times per paper unit, mipmapped. */
function fibreTexture(): DataTexture {
  const texture = new DataTexture(fibreHeights(), FIBRE.size, FIBRE.size, RedFormat);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(FIBRE.repeat, FIBRE.repeat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = FIBRE.anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Pushes the far edge of every wall (the one further from the camera along the layer's
 * normal) out across the screen, along its corners' `spread` as the screen sees it, by
 * `edgeWidth` drawing-buffer pixels: a cut edge face-on is a band that wide instead of a line
 * nothing can see, and pushing the far edge keeps the band facing the camera, whichever way
 * up the layer lies. The near edge is pulled back over the face by `edgeOverlap`, so no
 * crack of the backdrop shows between the face and its band. A wall seen straight along its spread has no screen direction and is
 * left as it is.
 */
function widenWalls(shader: WebGLProgramParametersWithUniforms, uniforms: EdgeUniforms): void {
  shader.uniforms.edgeWidth = uniforms.edgeWidth;
  shader.uniforms.edgeOverlap = uniforms.edgeOverlap;
  shader.uniforms.edgeResolution = uniforms.edgeResolution;
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nuniform float edgeWidth;\nuniform float edgeOverlap;\nuniform vec2 edgeResolution;\nattribute vec3 spread;',
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec3 rise = mat3( modelViewMatrix ) * mat3( instanceMatrix ) * vec3( 0.0, 0.0, 1.0 );
      bool far = position.z * dot( rise, - mvPosition.xyz ) < 0.0;
      float reach = - mvPosition.z * 0.01;
      vec3 outward = normalize( mat3( modelViewMatrix ) * mat3( instanceMatrix ) * spread );
      vec4 tip = projectionMatrix * vec4( mvPosition.xyz + outward * reach, 1.0 );
      vec2 across = ( tip.xy / tip.w - gl_Position.xy / gl_Position.w ) * edgeResolution;
      float span = length( across );
      if ( span > 1e-4 ) {
        float push = far ? edgeWidth : - edgeOverlap;
        gl_Position.xy += across / span * push * 2.0 / edgeResolution * gl_Position.w;
      }`,
    );
}

/** The wall material's own uniforms: the band's width and the drawing buffer's size, in pixels. */
interface EdgeUniforms {
  edgeWidth: { value: number };
  edgeOverlap: { value: number };
  edgeResolution: { value: Vector2 };
}

/** Clears the depth buffer: what a sheet drawn wholly in front of the one before starts with. */
const clearDepth = (renderer: WebGLRenderer): void => renderer.clearDepth();
const keepDepth = (): void => {};

/**
 * The paper's two instanced meshes and their materials; geometry is swapped per paper. A mesh
 * made with a `tint` is that colour instead of the paper's (the twin). `borrow` lets one mesh
 * draw another's paper without building it a second time.
 */
export class PaperMesh {
  readonly faces: InstancedMesh;
  readonly walls: InstancedMesh;
  private readonly fibre = fibreTexture();
  private readonly matrix = new Matrix4();
  private readonly placed = new Float64Array(16);
  private readonly edge: EdgeUniforms = {
    edgeWidth: { value: EDGE.widthPx },
    edgeOverlap: { value: EDGE.overlapPx },
    edgeResolution: { value: new Vector2(1, 1) },
  };
  /** True while the geometry belongs to another mesh (`borrow`), which disposes of it. */
  private borrowed = false;

  constructor(tint?: Color) {
    const faceMaterial = new MeshStandardMaterial({
      color: tint ?? new Color(colors.paper),
      roughness: PAPER_MATERIAL.roughness,
      metalness: PAPER_MATERIAL.metalness,
      bumpMap: this.fibre,
      bumpScale: PAPER_MATERIAL.bumpScale,
      side: DoubleSide,
    });
    const wallMaterial = new MeshStandardMaterial({
      color: tint ?? new Color(colors.paper),
      roughness: PAPER_MATERIAL.roughness,
      metalness: PAPER_MATERIAL.metalness,
      emissive: tint ?? new Color(colors.paperEdge),
      emissiveIntensity: PAPER_MATERIAL.edgeEmissive,
      side: FrontSide,
      // The band overlaps the face's edge: draw it over the face, not into it.
      polygonOffset: true,
      polygonOffsetFactor: EDGE.polygonOffset,
      polygonOffsetUnits: EDGE.polygonOffset,
    });
    wallMaterial.onBeforeCompile = (shader) => widenWalls(shader, this.edge);
    wallMaterial.customProgramCacheKey = () => 'paper-walls';
    this.faces = new InstancedMesh(new BufferGeometry(), faceMaterial, MAX_LAYERS);
    this.walls = new InstancedMesh(new BufferGeometry(), wallMaterial, MAX_LAYERS);
    // The paper is always in view (the camera is framed on it), so it is never culled: that
    // saves two bounding spheres over every instance at each fold step.
    this.faces.frustumCulled = false;
    this.walls.frustumCulled = false;
  }

  /** Replaces the geometry with a new paper, and draws as many instances as the plan has layers. */
  setPaper(region: Region, plan: FoldPlan): void {
    this.faces.count = plan.layers;
    this.walls.count = plan.layers;
    this.release();
    this.faces.geometry = faceGeometry(region);
    this.walls.geometry = wallGeometry(region, plan.omega);
  }

  /**
   * Draws the paper `from` holds now, with its geometry: nothing is built or copied. Call it
   * again whenever `from` is given a new paper, since that disposes of the geometry it had.
   */
  borrow(from: PaperMesh, plan: FoldPlan): void {
    this.faces.count = plan.layers;
    this.walls.count = plan.layers;
    this.release();
    this.borrowed = true;
    this.faces.geometry = from.faces.geometry;
    this.walls.geometry = from.walls.geometry;
  }

  /** Lets go of the geometry: disposed of when it is this mesh's own. */
  private release(): void {
    if (!this.borrowed) {
      this.faces.geometry.dispose();
      this.walls.geometry.dispose();
    }
    this.borrowed = false;
  }

  /**
   * Tells the walls the drawing buffer's size and pixel ratio, so the cut-edge band stays
   * EDGE.widthPx CSS pixels wide.
   */
  setScreen(width: number, height: number, pixelRatio: number): void {
    this.edge.edgeResolution.value.set(width, height);
    this.edge.edgeWidth.value = EDGE.widthPx * pixelRatio;
    this.edge.edgeOverlap.value = EDGE.overlapPx * pixelRatio;
  }

  /**
   * Where this sheet comes in the frame's drawing order (0 is the usual place), and whether it
   * is drawn over everything before it: the depth buffer is then cleared as it starts, so
   * nothing drawn earlier can show through it, whatever the depth test would have said.
   */
  setOrder(order: number, over: boolean): void {
    this.faces.renderOrder = order;
    this.walls.renderOrder = order === 0 ? 0 : order + 1;
    this.faces.onBeforeRender = over ? clearDepth : keepDepth;
  }

  /** Places every layer for fold angles `thetas` (π folded, 0 open). */
  setFold(plan: FoldPlan, thetas: readonly number[]): void {
    for (let k = 0; k < plan.layers; k++) {
      this.matrix.fromArray(layerMatrixInto(this.placed, plan, k, thetas, THICKNESS));
      this.faces.setMatrixAt(k, this.matrix);
      this.walls.setMatrixAt(k, this.matrix);
    }
    this.faces.instanceMatrix.needsUpdate = true;
    this.walls.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.release();
    for (const mesh of [this.faces, this.walls]) {
      (mesh.material as MeshStandardMaterial).dispose();
      mesh.dispose();
    }
    this.fibre.dispose();
  }
}
