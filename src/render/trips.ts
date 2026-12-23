import { along, driveAt, driveRoute, fitsAmong, nearby, overlaps, pathLength, route, type Point, type Pose, type Shape } from "./space";

/** One move of a piece from rest to rest, planned so it never passes through anything. */
export interface Trip {
  points: Point[];
  /** Seconds. */
  dur: number;
  /** Hops along the way (0 = rolls or shuffles). */
  hops: number;
  /** Hop height. */
  height: number;
  /** No way round: the piece is lifted over, like picking it up by hand. */
  lift: boolean;
  /** Height above the table at the start (e.g. stepping off a vehicle). */
  y0: number;
  /** Vehicles: headings before and after. */
  yaw?: { from: number; to: number };
  /** Vehicles: drives backwards, so it faces away from its headings. */
  reverse?: boolean;
}

/** Clears the tallest thing on the table (hordes and the red tent, just under 1). */
export const LIFT = 1.08;

export type Gait = "hop" | "shamble";

/** Plans a survivor (hopping) or a horde (shambling). `shapeAt` is its footprint at a point. */
export function planWalk(from: Point & { y?: number }, to: Point, shapeAt: (p: Point) => Shape, obstacles: Shape[], gait: Gait): Trip {
  const start = { x: from.x, z: from.z };
  const end = { x: to.x, z: to.z };
  const points = route(start, end, fitsAmong(shapeAt, nearby(start, end, obstacles)));
  const y0 = from.y ?? 0;
  if (!points) return { points: [start, end], dur: 0.8 + 0.1 * pathLength([start, end]), hops: 0, height: 0, lift: true, y0 };
  const len = pathLength(points);
  if (gait === "shamble") return { points, dur: 0.45 + 0.25 * len, hops: 1, height: 0.08, lift: false, y0 };
  const straight = points.length === 2;
  const hops = straight ? 1 : Math.max(2, Math.round(len / 0.55));
  return {
    points, hops, lift: false, y0,
    dur: straight ? 0.3 + Math.min(len, 6) * 0.07 : hops * 0.22,
    height: straight ? 0.22 + Math.min(len, 4) * 0.05 : 0.14,
  };
}

export function planDrive(from: Pose, to: Pose, half: { hw: number; hd: number }, obstacles: Shape[]): Trip {
  const yaw = { from: from.yaw, to: to.yaw };
  let points = driveRoute(from, to, half, obstacles);
  let reverse = false;
  if (!points || points.length > 2) {
    // Backing out is often shorter than turning round
    const back = { ...from, yaw: from.yaw + Math.PI };
    const other = driveRoute(back, to, half, obstacles);
    if (other && (!points || pathLength(other) < pathLength(points))) {
      points = other;
      reverse = true;
      yaw.from = back.yaw;
    }
  }
  const direct = [{ x: from.x, z: from.z }, { x: to.x, z: to.z }];
  if (!points) return { points: direct, dur: 1 + 0.1 * pathLength(direct), hops: 0, height: 0, lift: true, y0: 0, yaw };
  return { points, dur: 0.3 + 0.28 * pathLength(points), hops: 0, height: 0, lift: false, y0: 0, yaw, reverse };
}

/** Height of something carried over: straight up, across, straight down. */
export function liftHeight(t: number, y0: number, y1: number, top = LIFT) {
  const ease = (k: number) => k * k * (3 - 2 * k);
  if (t < 0.25) return y0 + (top - y0) * ease(t / 0.25);
  if (t > 0.75) return y1 + (top - y1) * ease((1 - t) / 0.25);
  return top;
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Where the piece is at `t` (0..1) of its trip. */
export function tripAt(trip: Trip, t: number): Pose & { y: number } {
  if (trip.lift) {
    const k = easeInOut(Math.min(Math.max((t - 0.25) / 0.5, 0), 1));
    const yaw = trip.yaw ? trip.yaw.from + Math.atan2(Math.sin(trip.yaw.to - trip.yaw.from), Math.cos(trip.yaw.to - trip.yaw.from)) * k : 0;
    return { ...along(trip.points, k), y: liftHeight(t, trip.y0, 0), yaw };
  }
  const k = easeInOut(t);
  const pose = trip.yaw ? driveAt(trip.points, trip.yaw.from, trip.yaw.to, k) : { ...along(trip.points, k), yaw: 0 };
  const hop = trip.hops ? Math.abs(Math.sin(k * Math.PI * trip.hops)) * trip.height : 0;
  if (trip.reverse) pose.yaw -= Math.PI;
  return { ...pose, y: hop + trip.y0 * (1 - t) ** 2 };
}

/** Whether anything in `shapes` is in the way of a trip. */
export function tripMeets(trip: Trip, shapeAt: (p: Point) => Shape, shapes: Shape[]) {
  if (!shapes.length) return false;
  const n = Math.max(2, Math.ceil(pathLength(trip.points) / 0.08));
  for (let i = 0; i <= n; i++) {
    const s = shapeAt(along(trip.points, i / n));
    if (shapes.some((o) => overlaps(s, o))) return true;
  }
  return false;
}
