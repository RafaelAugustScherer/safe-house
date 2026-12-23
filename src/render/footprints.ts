import { BOXES, COLUMNS, RED_TENT, ROWS, SAFE, TENTS, parse, type Cell, type Position } from "../engine/board";
import { disc, rect, turn, type Point, type Shape } from "./space";

/** How much room everything on the board takes, seen from above. One space is 1 x 1. */

/** Middle of a board space (or of the Safe House). */
export function centreOf(pos: Position): Point {
  if (pos === SAFE) return { x: 0, z: -(ROWS / 2 + 1.6) };
  const { col, row } = parse(pos);
  return { x: col - (COLUMNS.length - 1) / 2, z: -(row - ROWS / 2) };
}

export const hasProp = (pos: Position) => BOXES.includes(pos) || TENTS.includes(pos);

/** Boxes and tents sit towards the back of their space, leaving room in front for a piece. */
export const PROP_BACK = 0.2;
const PIECE_FRONT = 0.33;

/** Where a piece would like to stand: the middle of the space, or in front of its box or tent. */
export function standPoint(pos: Position): Point {
  const c = centreOf(pos);
  return { x: c.x, z: c.z + (pos === SAFE ? 1.2 : hasProp(pos) ? PIECE_FRONT : 0) };
}

// ------------------------------------------------------------------- props

export const CRATE = 0.38;
/** Pose that leans the crate's lid against its side, the way an opened crate is left. */
export const OPEN_LID = { x: CRATE / 2 + 0.1, y: CRATE * 0.52, rotZ: -1.25 };
export const CAMP_TENT = { width: 0.68, length: 0.54, height: 0.61 };
export const RED_TENT_SIZE = { width: 0.88, length: 0.6, height: 0.84 };

/** Stable small angle per board space, so props sit a little askew but never jump between visits. */
function jitter(key: string, range: number) {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (((h >>> 0) % 1000) / 1000 - 0.5) * 2 * range;
}

export function propPose(pos: Cell) {
  const c = centreOf(pos);
  const yaw = BOXES.includes(pos) ? jitter(pos, 0.3) : pos === RED_TENT ? 0 : jitter(pos, 0.1);
  return { x: c.x, z: c.z - PROP_BACK, yaw };
}

function crateShapes(pos: Cell): Shape[] {
  const p = propPose(pos);
  const half = CRATE / 2 + 0.025;
  // Room for the lid is always kept free, so a box can be opened at any time
  const lid = turn({ x: OPEN_LID.x + 0.015, z: 0 }, p.yaw);
  return [rect(p, half, half, p.yaw), rect({ x: p.x + lid.x, z: p.z + lid.z }, 0.105, half, p.yaw)];
}

function tentShape(pos: Cell): Shape {
  const p = propPose(pos);
  const size = pos === RED_TENT ? RED_TENT_SIZE : CAMP_TENT;
  return rect(p, size.width / 2 + 0.015, size.length / 2 + 0.015, p.yaw);
}

/** Everything that never moves: boxes, tents and the front of the Safe House. */
export const PROP_SHAPES: Shape[] = [
  ...BOXES.flatMap(crateShapes),
  ...TENTS.map(tentShape),
  rect(centreOf(SAFE), 1.9, 0.12),
];

// ------------------------------------------------------------------ pieces

/** Half the width of each survivor's picture, in turn order. */
const SURVIVOR_RADIUS = [0.135, 0.2, 0.135, 0.135, 0.14];
export const survivorRadius = (index: number) => SURVIVOR_RADIUS[index] ?? 0.2;
export const survivorShape = (index: number) => (p: Point) => disc(p, survivorRadius(index));
export const zombieShape = (p: Point) => disc(p, 0.22);
/** A horde that may turn to any side to face the camera. */
export const hordeShape = (p: Point) => disc(p, 0.46);
/** Most a horde may turn to the camera while it moves, or stands in front of a box or tent. */
export const HORDE_MAX_YAW = 0.4;
export const hordeFrontShape = (p: Point) => rect(p, 0.46, 0.2);

// ---------------------------------------------------------------- vehicles

export interface VehicleSpec {
  color: number;
  len: number;
  wid: number;
  h: number;
  wheels: 2 | 4;
  wheelR: number;
  /** Driver's cabin: middle and length along the vehicle. */
  cab?: { z: number; len: number };
  /** Where riders stand on top (z is forward), roomiest place first. */
  seats: Point[];
}

export const VEHICLES: Record<string, VehicleSpec> = {
  motorcycle: { color: 0x37474f, len: 0.55, wid: 0.12, h: 0.12, wheels: 2, wheelR: 0.09, seats: [{ x: 0, z: -0.2 }, { x: 0, z: 0.14 }] },
  bicycle: { color: 0x26a69a, len: 0.5, wid: 0.06, h: 0.06, wheels: 2, wheelR: 0.09, seats: [{ x: 0, z: -0.05 }] },
  buggy: { color: 0xf9a825, len: 0.6, wid: 0.4, h: 0.12, wheels: 4, wheelR: 0.09, cab: { z: 0.23, len: 0.13 }, seats: [{ x: -0.1, z: -0.15 }, { x: 0.165, z: 0.02 }] },
  tractor: { color: 0x2e7d32, len: 0.62, wid: 0.42, h: 0.28, wheels: 4, wheelR: 0.14, cab: { z: 0.12, len: 0.22 }, seats: [{ x: 0, z: -0.2 }] },
  pickup: { color: 0x1565c0, len: 0.8, wid: 0.44, h: 0.2, wheels: 4, wheelR: 0.09, cab: { z: 0.31, len: 0.15 }, seats: [{ x: 0, z: -0.22 }, { x: -0.14, z: 0.09 }, { x: 0.14, z: 0.09 }] },
};

export const vehicleSpec = (key: string) => VEHICLES[key] ?? VEHICLES.buggy;

/** Height riders stand at. */
export const deckHeight = (v: VehicleSpec) => 0.1 + v.h;

export const wheelZ = (v: VehicleSpec) => (v.wheels === 2 ? v.len / 2 - 0.05 : v.len / 2.6);

/** Half the width and length a vehicle takes, with its riders. */
export function vehicleHalf(v: VehicleSpec) {
  // The first seat goes to the widest rider
  const room = (i: number) => (i ? 0.14 : 0.2);
  return {
    hw: Math.max(v.wheels === 2 ? v.wid / 2 : v.wid / 2 + 0.06, ...v.seats.map((p, i) => Math.abs(p.x) + room(i))),
    hd: Math.max(v.len / 2, wheelZ(v) + v.wheelR, ...v.seats.map((p, i) => Math.abs(p.z) + room(i))),
  };
}
