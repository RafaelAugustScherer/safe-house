/**
 * Room on the table: where a piece may stand and how it gets somewhere without
 * passing through anything. Everything is seen from above, in board units (one space = 1).
 */

export interface Point {
  x: number;
  z: number;
}

/** A footprint on the table: a circle, or a box turned by `yaw` (like Object3D.rotation.y). */
export type Shape =
  | { kind: "disc"; x: number; z: number; r: number }
  | { kind: "rect"; x: number; z: number; hw: number; hd: number; yaw: number };

export const disc = (p: Point, r: number): Shape => ({ kind: "disc", x: p.x, z: p.z, r });
export const rect = (p: Point, hw: number, hd: number, yaw = 0): Shape => ({ kind: "rect", x: p.x, z: p.z, hw, hd, yaw });

/** Turns an offset the way Object3D.rotation.y does. */
export function turn(p: Point, yaw: number): Point {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: p.x * c + p.z * s, z: -p.x * s + p.z * c };
}

type Rect = Extract<Shape, { kind: "rect" }>;

function corners(r: Rect): Point[] {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const o = turn({ x: a * r.hw, z: b * r.hd }, r.yaw);
    return { x: r.x + o.x, z: r.z + o.z };
  });
}

function discRect(d: Extract<Shape, { kind: "disc" }>, r: Rect) {
  const l = turn({ x: d.x - r.x, z: d.z - r.z }, -r.yaw);
  return Math.hypot(Math.max(Math.abs(l.x) - r.hw, 0), Math.max(Math.abs(l.z) - r.hd, 0)) < d.r;
}

function rectRect(a: Rect, b: Rect) {
  const ca = corners(a);
  const cb = corners(b);
  // Boxes are apart when some side of either one separates all their corners
  for (const yaw of [a.yaw, b.yaw])
    for (const axis of [turn({ x: 1, z: 0 }, yaw), turn({ x: 0, z: 1 }, yaw)]) {
      const pa = ca.map((p) => p.x * axis.x + p.z * axis.z);
      const pb = cb.map((p) => p.x * axis.x + p.z * axis.z);
      if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
    }
  return true;
}

export function overlaps(a: Shape, b: Shape): boolean {
  if (a.kind === "disc") return b.kind === "disc" ? Math.hypot(a.x - b.x, a.z - b.z) < a.r + b.r : discRect(a, b);
  return b.kind === "disc" ? discRect(b, a) : rectRect(a, b);
}

/** Whether a piece fits at a point. */
export type Fits = (p: Point) => boolean;

export const fitsAmong = (shapeAt: (p: Point) => Shape, obstacles: Shape[]): Fits => (p) => {
  const s = shapeAt(p);
  return !obstacles.some((o) => overlaps(s, o));
};

/** The free point nearest to `want`; `want` itself when nothing within reach is free. */
export function freeSpot(want: Point, fits: Fits, reach = 1.5): Point {
  if (fits(want)) return want;
  for (let r = 0.04; r <= reach; r += 0.04)
    for (let i = 0; i < 32; i++) {
      // Try the sides first, then the front, then the back
      const a = ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 16;
      const p = { x: want.x + Math.cos(a) * r, z: want.z + Math.sin(a) * r };
      if (fits(p)) return p;
    }
  return want;
}

function clearLine(a: Point, b: Point, fits: Fits) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.012));
  for (let i = 1; i < n; i++) if (!fits({ x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n })) return false;
  return true;
}

export function pathLength(points: Point[]) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  return sum;
}

const GRID = 0.08;
const MARGIN = 1.4;
const BUCKET = 0.02;
/** A way round longer than this much extra is not worth walking. */
const MAX_DETOUR = 2.4;

/** The obstacles close enough to matter for a move between two points. */
export function nearby(a: Point, b: Point, obstacles: Shape[]): Shape[] {
  const area = rect({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, Math.abs(a.x - b.x) / 2 + MARGIN + 0.6, Math.abs(a.z - b.z) / 2 + MARGIN + 0.6);
  return obstacles.filter((o) => overlaps(area, o));
}

/** Shortest way from `from` to `to` where the piece always fits, or null when there is none nearby. */
export function route(from: Point, to: Point, fits: Fits): Point[] | null {
  if (clearLine(from, to, fits)) return [from, to];
  const x0 = Math.min(from.x, to.x) - MARGIN;
  const z0 = Math.min(from.z, to.z) - MARGIN;
  const w = Math.ceil((Math.abs(from.x - to.x) + MARGIN * 2) / GRID) + 1;
  const h = Math.ceil((Math.abs(from.z - to.z) + MARGIN * 2) / GRID) + 1;
  const at = (i: number): Point => ({ x: x0 + (i % w) * GRID, z: z0 + Math.floor(i / w) * GRID });
  const limit = Math.hypot(from.x - to.x, from.z - to.z) + MAX_DETOUR;
  const free = new Map<number, boolean>();
  const isFree = (i: number) => {
    let f = free.get(i);
    if (f === undefined) free.set(i, (f = fits(at(i))));
    return f;
  };
  const guess = (i: number) => Math.hypot(at(i).x - to.x, at(i).z - to.z);
  const cost = new Map<number, number>();
  const prev = new Map<number, number>();
  // Grid points still to try, in buckets by estimated length
  const open: number[][] = [];
  const add = (i: number) => (open[Math.floor((cost.get(i)! + guess(i)) / BUCKET)] ??= []).push(i);
  const done = new Set<number>();
  // The start and end are rarely on the grid: join them to the free grid points around them
  const near = (p: Point) => {
    const out: number[] = [];
    const cx = Math.round((p.x - x0) / GRID);
    const cz = Math.round((p.z - z0) / GRID);
    for (let dz = -2; dz <= 2; dz++)
      for (let dx = -2; dx <= 2; dx++) {
        const i = (cz + dz) * w + cx + dx;
        if (cx + dx >= 0 && cx + dx < w && cz + dz >= 0 && cz + dz < h && isFree(i) && clearLine(p, at(i), fits)) out.push(i);
      }
    return out;
  };
  const goals = new Set(near(to));
  for (const i of near(from)) {
    cost.set(i, Math.hypot(at(i).x - from.x, at(i).z - from.z));
    add(i);
  }
  for (let b = 0; b * BUCKET <= limit; ) {
    const best = open[b]?.pop();
    if (best === undefined) {
      b++;
      continue;
    }
    if (done.has(best)) continue;
    done.add(best);
    if (goals.has(best)) {
      const points = [to];
      for (let i: number | undefined = best; i !== undefined; i = prev.get(i)) points.unshift(at(i));
      points.unshift(from);
      return straighten(points, fits);
    }
    const bx = best % w;
    const bz = Math.floor(best / w);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = bx + dx;
        const nz = bz + dz;
        if (nx < 0 || nx >= w || nz < 0 || nz >= h) continue;
        const n = nz * w + nx;
        const c = cost.get(best)! + Math.hypot(dx, dz) * GRID;
        if (done.has(n) || c >= (cost.get(n) ?? Infinity) - 1e-9 || !isFree(n) || !clearLine(at(best), at(n), fits)) continue;
        cost.set(n, c);
        prev.set(n, best);
        add(n);
        b = Math.min(b, Math.floor((c + guess(n)) / BUCKET));
      }
  }
  return null;
}

/** Drops the corners a piece can cut without touching anything. */
function straighten(points: Point[], fits: Fits): Point[] {
  const out = [points[0]];
  let i = 0;
  while (i < points.length - 1) {
    let j = points.length - 1;
    while (j > i + 1 && !clearLine(points[i], points[j], fits)) j--;
    out.push(points[j]);
    i = j;
  }
  return out;
}

/** The point a fraction `k` (0..1) of the way along a path. */
export function along(points: Point[], k: number): Point {
  let left = pathLength(points) * Math.min(Math.max(k, 0), 1);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= d && d > 0) return { x: a.x + ((b.x - a.x) * left) / d, z: a.z + ((b.z - a.z) * left) / d };
    left -= d;
  }
  return points[points.length - 1];
}

// ---------------------------------------------------------------- vehicles

export interface Pose extends Point {
  yaw: number;
}

/** The shortest signed turn from one angle to another. */
const turnBy = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
/** Distance over which a vehicle swings from one heading to the next. */
const SWING = 0.35;

/** Where a vehicle is and faces at a fraction `k` of its drive: it noses along the path and ends facing `endYaw`. */
export function driveAt(points: Point[], startYaw: number, endYaw: number, k: number): Pose {
  const p = along(points, k);
  const total = pathLength(points);
  const s = total * k;
  let yaw = startYaw;
  let last = startYaw; // full heading of the previous stretch, so turns add up without ever flipping over
  let d = 0;
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    if (len < 1e-6) continue;
    const heading = Math.atan2(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    // Swing around each corner, half before it and half after
    const start = i === 1 ? 0 : d - SWING / 2;
    const by = turnBy(last, heading);
    yaw += by * Math.min(Math.max((s - start) / SWING, 0), 1);
    last += by;
    d += len;
  }
  yaw += turnBy(last, endYaw) * Math.min(Math.max((s - (total - SWING)) / SWING, 0), 1);
  return { ...p, yaw };
}

/** A drive where the whole vehicle stays clear of the obstacles, or null. */
export function driveRoute(from: Pose, to: Pose, half: { hw: number; hd: number }, obstacles: Shape[]): Point[] | null {
  obstacles = nearby(from, to, obstacles);
  const longest = Math.hypot(half.hw, half.hd);
  const clear = (points: Point[]) => {
    for (let i = 1; i < 250; i++) {
      const p = driveAt(points, from.yaw, to.yaw, i / 250);
      if (obstacles.some((o) => overlaps(rect(p, half.hw + 0.002, half.hd + 0.002, p.yaw), o))) return false;
    }
    return true;
  };
  const wide = [half.hw, (half.hw * 2 + longest) / 3, (half.hw + longest * 2) / 3, longest];
  // Pull out straight ahead first when there is no room to turn on the spot
  for (const ahead of [0, 0.3, 0.5, 0.7, 0.9]) {
    const start = { x: from.x + Math.sin(from.yaw) * ahead, z: from.z + Math.cos(from.yaw) * ahead };
    for (const r of wide) {
      const fits = fitsAmong((p) => disc(p, r), obstacles);
      if (ahead && !fits(start)) continue;
      const points = route(start, to, fits);
      if (!points) continue;
      if (ahead) points.unshift({ x: from.x, z: from.z });
      if (clear(points)) return points;
    }
  }
  return null;
}

/** The free place nearest to `want` for a vehicle, trying each heading in turn at every distance. */
export function parkingSpot(want: Point, yaws: number[], half: { hw: number; hd: number }, obstacles: Shape[]): Pose {
  let best: Pose | null = null;
  let bestD = Infinity;
  for (const yaw of yaws) {
    const fits = fitsAmong((p) => rect(p, half.hw + 0.006, half.hd + 0.006, yaw), obstacles);
    const p = freeSpot(want, fits);
    const d = Math.hypot(p.x - want.x, p.z - want.z);
    if (fits(p) && d < bestD - 0.02) [best, bestD] = [{ ...p, yaw }, d];
  }
  return best ?? { ...want, yaw: yaws[0] };
}
