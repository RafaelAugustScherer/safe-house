// Board layout. Safe House is above the top row; survivors start on the
// start line (row 0) below row 1 and move up.
export const COLUMNS = ["A", "B", "C", "D", "E", "F", "G", "H", "I"] as const;
export const ROWS = 12;
export const START_ROW = 0;
export const SAFE = "SAFE";

export type Cell = string; // "A0".."I12"
export type Position = Cell | typeof SAFE;

// Fixed positions from the approved board draft (v1).
// Zombies sit on the spaces printed with a "Z"; the hordes start on either
// side of the Red Tent, in the centre of the board (PDF, "Positioning").
export const RED_TENT: Cell = "E6";
export const ZOMBIE_SPAWNS: Cell[] = ["B3", "G3", "A5", "C8", "H8", "E10", "G11", "B12"];
export const HORDE_SPAWNS: Cell[] = ["D6", "F6"];
export const BOXES: Cell[] = ["A2", "E2", "I4", "C5", "G7", "A9", "F9", "I11"];
export const TENTS: Cell[] = ["C2", "H5", "E8", "H10", "C11", RED_TENT];

export function cell(col: number, row: number): Cell {
  return `${COLUMNS[col]}${row}`;
}

export function parse(c: Cell): { col: number; row: number } {
  return { col: COLUMNS.indexOf(c[0] as (typeof COLUMNS)[number]), row: Number(c.slice(1)) };
}

export function inBoard(col: number, row: number): boolean {
  return col >= 0 && col < COLUMNS.length && row >= START_ROW && row <= ROWS;
}

/** Chebyshev distance: diagonals count as one space. */
export function distance(a: Cell, b: Cell): number {
  const p = parse(a);
  const q = parse(b);
  return Math.max(Math.abs(p.col - q.col), Math.abs(p.row - q.row));
}

/** Spaces a survivor may step to: forward (towards the Safe House) or sideways. */
export function forwardOrSideways(from: Cell): Position[] {
  const { col, row } = parse(from);
  const out: Position[] = [];
  if (row === ROWS) out.push(SAFE);
  else out.push(cell(col, row + 1));
  if (inBoard(col - 1, row)) out.push(cell(col - 1, row));
  if (inBoard(col + 1, row)) out.push(cell(col + 1, row));
  return out;
}

export function neighbours(c: Cell): Cell[] {
  const { col, row } = parse(c);
  const out: Cell[] = [];
  for (let dc = -1; dc <= 1; dc++)
    for (let dr = -1; dr <= 1; dr++) {
      if (!dc && !dr) continue;
      if (inBoard(col + dc, row + dr)) out.push(cell(col + dc, row + dr));
    }
  return out;
}

/** How far up the board a position is (Safe House counts as beyond the top). */
export function progress(p: Position | null): number {
  if (p === null) return -1;
  if (p === SAFE) return ROWS + 1;
  return parse(p).row;
}
