import { describe, expect, it } from "vitest";
import { COLUMNS } from "./board";
import { apply, canPassBy, legalDrives, legalSteps, newGame, rideCandidates } from "./engine";
import { seeded, type Rng } from "./rng";
import type { Action, GameState } from "./types";

/** Picks a random legal action for whoever has to act. */
function botAction(s: GameState, rng: Rng): Action {
  const t = s.turn;
  const pick = <T>(xs: T[]) => xs[Math.floor(rng() * xs.length)];
  if (t.phase === "initRoll") return { type: "initRoll", playerId: t.pending[0] };
  if (t.phase === "offer") return { type: "respond", playerId: t.offer!.to, accept: rng() < 0.7 };
  const id = t.playerId;
  const p = s.players[id];
  switch (t.phase) {
    case "chooseColumn": {
      const taken = s.order.map((o) => s.players[o].column);
      return { type: "chooseColumn", playerId: id, column: pick(COLUMNS.map((_, i) => i).filter((i) => !taken.includes(i))) };
    }
    case "roll": return { type: "roll", playerId: id };
    case "move": {
      // Mostly head for the Safe House, like a person would.
      const steps = legalSteps(s, id);
      const up = steps.find((c) => c === "SAFE" || Number(c.slice(1)) > Number(String(p.pos).slice(1)));
      return { type: "step", playerId: id, to: up && rng() < 0.75 ? up : pick(steps) };
    }
    case "combat":
      if (p.items.some((c) => c.startsWith("map#")) && t.threats[0].kind !== "horde" && (rng() < 0.5 || !p.weapons.length)) return { type: "useMap", playerId: id };
      return { type: "fight", playerId: id, weapon: pick(p.weapons) };
    case "loot":
      if (canPassBy(s, id) && rng() < 0.5) return { type: "passBy", playerId: id };
      return { type: "loot", playerId: id };
    case "discard": return { type: "discard", playerId: id, card: pick([...p.items, ...p.weapons]) };
    case "vehicle": {
      const riders = rideCandidates(s, id);
      if (riders.length && rng() < 0.5) return { type: "offerRide", playerId: id, to: riders[0].id };
      const drives = legalDrives(s, id);
      if (!drives.length || rng() < 0.1) return { type: "park", playerId: id };
      return { type: "drive", playerId: id, to: pick(drives) };
    }
    case "actions":
      if (p.infected && p.items.some((c) => c.startsWith("firstAid#"))) return { type: "useFirstAid", playerId: id };
      return { type: "endTurn", playerId: id };
  }
  throw new Error(`no action for ${t.phase}`);
}

describe("random full games", () => {
  it("always finish without getting stuck", () => {
    let finished = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const rng = seeded(seed);
      const n = 2 + (seed % 4);
      let s = newGame("p0", "P0", "red", rng);
      for (let i = 1; i < n; i++) s = apply(s, { type: "join", playerId: `p${i}`, name: `P${i}`, color: "red" }, rng);
      s = apply(s, { type: "start", playerId: "p0" }, rng);
      let steps = 0;
      while (s.status !== "finished" && steps < 5000) {
        const a = botAction(s, rng);
        try {
          s = apply(s, a, rng);
        } catch (e) {
          throw new Error(`seed ${seed} step ${steps}: ${String(e)} on ${JSON.stringify(a)} in phase ${s.turn.phase}`);
        }
        steps++;
        // Invariants
        const total = Object.values(s.decks).reduce((x, d) => x + d.length, 0) +
          s.order.reduce((x, id) => x + s.players[id].items.length + s.players[id].weapons.length, 0) +
          (s.turn.vehicle ? 1 : 0);
        expect(total, `seed ${seed}: card count`).toBe(40);
      }
      if (s.status === "finished") finished++;
    }
    expect(finished).toBeGreaterThan(200);
  }, 120_000);
});
