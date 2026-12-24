import { describe, expect, it } from "vitest";
import { BOXES, COLUMNS, HORDE_SPAWNS, ROWS, TENTS, ZOMBIE_SPAWNS, cell, distance, forwardOrSideways, SAFE, type Cell, type Position } from "../engine/board";
import { PROP_SHAPES, VEHICLES, hordeFrontShape, hordeShape, survivorRadius, survivorShape, standPoint, vehicleHalf, zombieShape } from "./footprints";
import { disc, fitsAmong, freeSpot, overlaps, parkingSpot, rect, type Shape } from "./space";
import { planDrive, planWalk, tripAt, type Trip } from "./trips";

const CELLS: Cell[] = [];
for (let row = 0; row <= ROWS; row++) for (let col = 0; col < COLUMNS.length; col++) CELLS.push(cell(col, row));
const PROP_CELLS = [...BOXES, ...TENTS];
const STEPS = CELLS.flatMap((from) => forwardOrSideways(from).map((to): [Cell, Position] => [from, to]));
const monsters = (skip: Position[]): Shape[] => [
  ...ZOMBIE_SPAWNS.filter((c) => !skip.includes(c)).map((c) => zombieShape(standPoint(c))),
  ...HORDE_SPAWNS.filter((c) => !skip.includes(c)).map((c) => hordeShape(standPoint(c))),
];

/** The first moment a trip touches something, or null. */
function touches(trip: Trip, shapeAt: (p: ReturnType<typeof tripAt>) => Shape, obstacles: Shape[]) {
  for (let i = 0; i <= 200; i++) {
    const p = tripAt(trip, i / 200);
    if (trip.lift && p.y > 1) continue; // above everything
    const s = shapeAt(p);
    if (obstacles.some((o) => overlaps(s, o))) return i / 200;
  }
  return null;
}

describe("room on the board", () => {
  it("lets every survivor stand on every space without touching its box or tent", () => {
    for (const c of CELLS)
      for (let i = 0; i < 5; i++) expect(fitsAmong(survivorShape(i), PROP_SHAPES)(standPoint(c)), `${c} survivor ${i}`).toBe(true);
  });

  it("finds separate spots for five survivors on one space", () => {
    for (const c of ["E1", ...BOXES, ...TENTS]) {
      const taken = [...PROP_SHAPES];
      for (let i = 0; i < 5; i++) {
        const shape = survivorShape(i);
        const fits = fitsAmong(shape, taken);
        const p = freeSpot(standPoint(c), fits);
        expect(fits(p), `${c} survivor ${i}`).toBe(true);
        taken.push(shape(p));
      }
    }
  });
});

describe("moving on the board", () => {
  it("walks every step around boxes, tents, zombies and hordes", () => {
    for (const [from, to] of STEPS)
      for (const i of [0, 1]) {
        const others = [...PROP_SHAPES, ...monsters([from, to])];
        const trip = planWalk(standPoint(from), standPoint(to), survivorShape(i), others, "hop");
        expect(touches(trip, (p) => disc(p, survivorRadius(i) - 0.003), others), `${from} to ${to}, survivor ${i}`).toBeNull();
        // Only the gap between the red tent and a horde is too narrow to walk through
        if (trip.lift) expect(HORDE_SPAWNS.some((h) => to !== SAFE && distance(h, from) <= 1), `${from} to ${to} is lifted`).toBe(true);
      }
  });

  it("goes around the red tent once the hordes are gone", () => {
    const trip = planWalk(standPoint("E6"), standPoint("E7"), survivorShape(0), PROP_SHAPES, "hop");
    expect(trip.lift).toBe(false);
    expect(trip.points.length).toBeGreaterThan(2);
  });

  it("moves hordes to every neighbouring space without touching anything", () => {
    for (const from of CELLS)
      for (const to of CELLS.filter((c) => distance(from, c) === 1)) {
        if (!PROP_CELLS.some((p) => distance(p, from) <= 1 || distance(p, to) <= 1)) continue; // nothing near
        const trip = planWalk(standPoint(from), standPoint(to), hordeFrontShape, PROP_SHAPES, "shamble");
        expect(touches(trip, (p) => rect(p, 0.455, 0.195), PROP_SHAPES), `${from} to ${to}`).toBeNull();
      }
  }, 60_000);

  it.each(Object.keys(VEHICLES))("drives the %s off around the box it was found in", (key) => {
    const half = vehicleHalf(VEHICLES[key]);
    const start = parkingSpot(standPoint("E2"), [Math.PI / 2, 0], half, PROP_SHAPES);
    for (const to of ["D2", "E3", "F2"]) {
      const a = standPoint("E2");
      const b = standPoint(to);
      const end = parkingSpot(b, [Math.atan2(b.x - a.x, b.z - a.z), Math.PI / 2, 0], half, PROP_SHAPES);
      expect(planDrive(start, end, half, PROP_SHAPES).lift, `to ${to}`).toBe(false);
    }
  });

  it.each(Object.keys(VEHICLES))("drives the %s on every step without touching anything", (key) => {
    const half = vehicleHalf(VEHICLES[key]);
    for (const [from, to] of STEPS) {
      if (![...PROP_CELLS, ...ZOMBIE_SPAWNS, ...HORDE_SPAWNS].some((c) => distance(c, from) <= 1)) continue; // nothing near
      const others = [...PROP_SHAPES, ...monsters([])];
      const a = standPoint(from);
      const b = standPoint(to);
      const start = parkingSpot(a, [Math.PI, Math.PI / 2], half, others);
      const end = parkingSpot(b, [Math.atan2(b.x - a.x, b.z - a.z), Math.PI / 2, 0], half, others);
      const trip = planDrive(start, end, half, others);
      expect(touches(trip, (p) => rect(p, half.hw - 0.004, half.hd - 0.004, p.yaw), others), `${from} to ${to}`).toBeNull();
    }
  }, 60_000);
});
