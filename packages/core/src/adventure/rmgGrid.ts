// The random map generator's (rmg.ts) shared pieces: the grid of tiles (index <-> x, y, level; steps; the seed's
// draws) and the zones it is cut into, with the things placed on it. Split from rmg.ts (2026-11-04).
import type { ObjectTemplate } from "@heroes/formats";
import { type HasRng, random } from "../rng.ts";
import type { RmgZone } from "./rmgTemplates.ts";
import type { RandomMapOptions } from "./rmg.ts";

export interface Zone {
  id: number;
  /** 0 the surface, 1 underground. */
  level: number;
  /** -1 for treasure zones. */
  player: number;
  /** 0 start, 1 treasure, 2 the centre, 3 a lake. */
  tier: number;
  cx: number;
  cy: number;
  terrain: number;
  faction: number;
  tiles: number[];
  /** Where paths inside the zone start: the town's gate, or the middle. */
  hub: number;
  /** A template's zone: what it holds (rmgTemplates.ts). */
  spec?: RmgZone;
  /** Its distances count for less the larger its share of the map (a template's zone sizes). */
  share?: number;
}

export interface Placed {
  template: ObjectTemplate;
  x: number;
  y: number;
  z: number;
  id: number;
  subid: number;
  data: Record<string, unknown>;
}

/** The map's tiles as numbers (z * N * N + y * N + x) and the seed's draws, for one attempt at a map. */
export interface Grid {
  rng: HasRng;
  /** The map's side; tiles a level; levels; tiles in all. */
  N: number;
  NN: number;
  L: number;
  T: number;
  idx(x: number, y: number, z: number): number;
  X(i: number): number;
  Y(i: number): number;
  Z(i: number): number;
  inside(x: number, y: number): boolean;
  /** The tile dx, dy from i on its level, or -1 off the map. */
  step(i: number, dx: number, dy: number): number;
  pick<T>(xs: T[]): T;
  shuffle<T>(xs: T[]): T[];
}

export function makeGrid(o: RandomMapOptions, rng: HasRng): Grid {
  const N = o.size;
  const NN = N * N;
  const L = o.underground ? 2 : 1;
  const T = L * NN;
  const idx = (x: number, y: number, z: number) => z * NN + y * N + x;
  const X = (i: number) => i % N;
  const Y = (i: number) => Math.floor(i / N) % N;
  const Z = (i: number) => Math.floor(i / NN);
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < N && y < N;
  const step = (i: number, dx: number, dy: number) => (inside(X(i) + dx, Y(i) + dy) ? i + dy * N + dx : -1);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(random(rng) * xs.length)];
  const shuffle = <T,>(xs: T[]): T[] => {
    for (let i = xs.length - 1; i > 0; i--) {
      const j = Math.floor(random(rng) * (i + 1));
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
    return xs;
  };
  return { rng, N, NN, L, T, idx, X, Y, Z, inside, step, pick, shuffle };
}

/** Distance by square root, which every JavaScript engine computes exactly alike (Math.hypot needn't). */
export function dist(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

/** Value noise in -1..1, smoothed over `cell` tiles. */
export function smoothNoise(rng: HasRng, n: number, cell: number): Float32Array {
  const g = Math.ceil(n / cell) + 2;
  const grid = Array.from({ length: g * g }, () => random(rng) * 2 - 1);
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const fx = x / cell;
      const fy = y / cell;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const v = (a: number, b: number) => grid[(y0 + b) * g + x0 + a];
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      out[y * n + x] = (v(0, 0) * (1 - sx) + v(1, 0) * sx) * (1 - sy) + (v(0, 1) * (1 - sx) + v(1, 1) * sx) * sy;
    }
  return out;
}
