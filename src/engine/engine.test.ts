import { describe, expect, it } from "vitest";
import { SAFE } from "./board";
import { apply, canPassBy, hasOptionalActions, legalSteps, NeedDice, newGame, RuleError } from "./engine";
import { dice, seeded } from "./rng";
import type { Action, GameState } from "./types";

const A = "alice";
const B = "bob";

function play(s: GameState, a: Action, ...faces: number[]) {
  return apply(s, a, faces.length ? dice(...faces) : seeded(1));
}

/** Two players, Alice first in column E, Bob in column F, both armed. */
function started(): GameState {
  let s = newGame(A, "Alice", "red", seeded(7));
  s = play(s, { type: "join", playerId: B, name: "Bob", color: "blue" });
  s = play(s, { type: "start", playerId: A });
  s = play(s, { type: "initRoll", playerId: A }, 6);
  s = play(s, { type: "initRoll", playerId: B }, 2);
  s = play(s, { type: "chooseColumn", playerId: A, column: 4 });
  s = play(s, { type: "chooseColumn", playerId: B, column: 5 });
  return s;
}

describe("setup", () => {
  it("orders players by opening roll and re-rolls ties", () => {
    let s = newGame(A, "Alice", "red", seeded(1));
    s = play(s, { type: "join", playerId: B, name: "Bob", color: "red" });
    expect(s.players[B].color).toBe("blue"); // colour taken -> next free
    s = play(s, { type: "start", playerId: A });
    s = play(s, { type: "initRoll", playerId: A }, 3);
    s = play(s, { type: "initRoll", playerId: B }, 3);
    expect(s.turn.pending).toEqual([A, B]);
    s = play(s, { type: "initRoll", playerId: A }, 1);
    s = play(s, { type: "initRoll", playerId: B }, 5);
    expect(s.order).toEqual([B, A]);
    expect(s.turn).toMatchObject({ phase: "chooseColumn", playerId: B });
  });

  it("gives everyone a starting weapon and starts on the start line", () => {
    const s = started();
    expect(s.status).toBe("playing");
    expect(s.players[A].pos).toBe("E0");
    expect(s.players[A].weapons).toHaveLength(1);
    expect(s.players[B].weapons).toHaveLength(1);
    expect(s.turn).toMatchObject({ playerId: A, phase: "roll" });
  });

  it("rejects a taken column", () => {
    let s = newGame(A, "Alice", "red");
    s = play(s, { type: "join", playerId: B, name: "Bob", color: "blue" });
    s = play(s, { type: "start", playerId: A });
    s = play(s, { type: "initRoll", playerId: A }, 6);
    s = play(s, { type: "initRoll", playerId: B }, 2);
    s = play(s, { type: "chooseColumn", playerId: A, column: 4 });
    expect(() => play(s, { type: "chooseColumn", playerId: B, column: 4 })).toThrow(RuleError);
  });
});

describe("movement", () => {
  it("moves the difference of two dice and re-rolls doubles", () => {
    let s = started();
    s = play(s, { type: "roll", playerId: A }, 4, 4, 5, 2);
    expect(s.turn.stepsLeft).toBe(3);
    expect(legalSteps(s, A).sort()).toEqual(["D0", "E1", "F0"]);
  });

  it("never moves backwards and never into a monster", () => {
    let s = started();
    s.players[A].pos = "B4"; // zombie at B3 below, A5 diagonal
    s.zombies = ["B3"];
    s.hordes = [];
    s = play(s, { type: "roll", playerId: A }, 1, 3);
    expect(legalSteps(s, A).sort()).toEqual(["A4", "B5", "C4"]);
  });

  it("ends the turn when the steps run out on an empty space", () => {
    let s = started();
    s.zombies = [];
    s.hordes = [];
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "E1" });
    expect(s.turn.phase).toBe("actions");
    s = play(s, { type: "endTurn", playerId: A });
    expect(s.turn).toMatchObject({ playerId: B, phase: "roll" });
  });

  it("reaches the Safe House from the top row", () => {
    let s = started();
    s.players[A].pos = "D12";
    s.zombies = [];
    s.hordes = [];
    s = play(s, { type: "roll", playerId: A }, 1, 2);
    s = play(s, { type: "step", playerId: A, to: SAFE });
    expect(s.players[A]).toMatchObject({ status: "safe", safeOrder: 1 });
    expect(s.turn.playerId).toBe(B);
  });
});

describe("zombies", () => {
  function nextToZombie(weapon: string) {
    let s = started();
    s.players[A].weapons = [weapon];
    s.players[A].weaponUses = { [weapon]: 0 };
    s.players[A].pos = "E2";
    s.zombies = ["F4"];
    s.hordes = ["A12"];
    s = play(s, { type: "roll", playerId: A }, 1, 3);
    s = play(s, { type: "step", playerId: A, to: "E3" }); // diagonal to F4
    expect(s.turn.phase).toBe("combat");
    return s;
  }

  it("kills the zombie with a good roll and keeps moving", () => {
    let s = nextToZombie("axe#1");
    s = play(s, { type: "fight", playerId: A, weapon: "axe#1" }, 3, 6);
    expect(s.zombies).toEqual([]);
    expect(s.turn.phase).toBe("move");
    expect(s.players[A].weaponUses["axe#1"]).toBe(1);
  });

  it("a melee miss kills the survivor, who respawns while nobody is safe", () => {
    let s = nextToZombie("axe#1");
    s = play(s, { type: "fight", playerId: A, weapon: "axe#1" }, 4, 6);
    expect(s.players[A]).toMatchObject({ pos: "E0", status: "alive", weapons: [], deaths: 1 });
    expect(s.turn.playerId).toBe(B);
  });

  it("a firearm miss still kills the zombie but infects, and makes noise", () => {
    let s = nextToZombie("glock#1");
    s = play(s, { type: "fight", playerId: A, weapon: "glock#1" }, 5, 6);
    expect(s.zombies).toEqual([]);
    expect(s.players[A].infected).toBe(2);
    expect(s.hordes).toEqual(["B11"]); // moved one space towards Alice
  });

  it("weapons wear out after two uses", () => {
    let s = nextToZombie("axe#1");
    s.players[A].weaponUses["axe#1"] = 1;
    s = play(s, { type: "fight", playerId: A, weapon: "axe#1" }, 1, 1);
    expect(s.players[A].weapons).toEqual([]);
    expect(s.decks.weapon.at(-1)).toBe("axe#1");
  });

  it("dies at once with no weapon and no map", () => {
    let s = started();
    s.players[A].weapons = [];
    s.players[A].pos = "E2";
    s.zombies = ["E4"];
    s = play(s, { type: "roll", playerId: A }, 1, 2);
    s = play(s, { type: "step", playerId: A, to: "E3" });
    expect(s.players[A].deaths).toBe(1);
  });

  it("a map hides from the zombie once", () => {
    let s = nextToZombie("axe#1");
    s.players[A].items = ["map#1"];
    s.turn.stepsLeft = 2;
    s = play(s, { type: "useMap", playerId: A });
    expect(s.players[A].items).toEqual([]);
    expect(s.zombies).toEqual(["F4"]);
    expect(s.turn.phase).toBe("move");
    s = play(s, { type: "step", playerId: A, to: "D3" }); // still out of reach (F4 is 2 away)
    expect(s.turn.phase).toBe("move");
  });

  it("infection kills after two rounds unless healed", () => {
    let s = started();
    s.players[A].infected = 2;
    s.zombies = [];
    s.hordes = [];
    s = play(s, { type: "roll", playerId: A }, 1, 2);
    s = play(s, { type: "step", playerId: A, to: "E1" });
    s = play(s, { type: "endTurn", playerId: A });
    s = play(s, { type: "roll", playerId: B }, 1, 2);
    s = play(s, { type: "step", playerId: B, to: "F1" });
    s = play(s, { type: "endTurn", playerId: B });
    expect(s.players[A].infected).toBe(1);
    s = play(s, { type: "roll", playerId: A }, 1, 2);
    s = play(s, { type: "step", playerId: A, to: "D1" }); // nobody near and no First Aid: the turn ends by itself
    s = play(s, { type: "roll", playerId: B }, 1, 2);
    s = play(s, { type: "step", playerId: B, to: "G1" });
    expect(s.players[A].deaths).toBe(1);
  });
});

describe("ending the turn by itself", () => {
  it("passes the turn when the move ends with nothing left to do", () => {
    let s = started();
    s.zombies = [];
    s.hordes = [];
    s.players[B].pos = "I0";
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "E1" });
    expect(s.turn).toMatchObject({ playerId: B, phase: "roll" });
    expect(s.log.at(-1)).toMatchObject({ key: "autoEnd", params: { player: A } });
  });

  it("waits while a survivor nearby can be given a card", () => {
    let s = started();
    s.zombies = [];
    s.hordes = [];
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "E1" });
    expect(s.turn).toMatchObject({ playerId: A, phase: "actions" });
    expect(hasOptionalActions(s, A)).toBe(true);
  });

  it("waits for an infected survivor to use First Aid, then passes the turn", () => {
    let s = started();
    s.zombies = [];
    s.hordes = [];
    s.players[B].pos = "I0";
    s.players[A].infected = 2;
    s.players[A].items = [s.decks.item.find((c) => c.startsWith("firstAid#"))!];
    s.decks.item = s.decks.item.filter((c) => c !== s.players[A].items[0]);
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "E1" });
    expect(s.turn).toMatchObject({ playerId: A, phase: "actions" });
    s = play(s, { type: "useFirstAid", playerId: A });
    expect(s.players[A].infected).toBe(0);
    expect(s.turn).toMatchObject({ playerId: B, phase: "roll" });
  });

  it("passes the turn once a nearby survivor's hands are full and nothing can be traded", () => {
    let s = started();
    s.zombies = [];
    s.hordes = [];
    s.players[B].items = [];
    s.players[B].weapons = [];
    s.players[B].weaponUses = {};
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "E1" });
    expect(s.turn).toMatchObject({ playerId: A, phase: "actions" });
    s = play(s, { type: "give", playerId: A, to: B, card: s.players[A].weapons[0] });
    expect(s.turn).toMatchObject({ playerId: B, phase: "roll" });
  });
});

describe("hordes", () => {
  it("only strong guns can beat the horde; failing is death", () => {
    let s = started();
    s.players[A].weapons = ["m1#1"];
    s.players[A].weaponUses = { "m1#1": 0 };
    s.players[A].pos = "E4";
    s.zombies = [];
    s = play(s, { type: "roll", playerId: A }, 1, 2);
    s = play(s, { type: "step", playerId: A, to: "E5" }); // next to D6 and F6
    expect(s.turn.threats.map((t) => t.kind)).toEqual(["horde", "horde"]);
    s = play(s, { type: "fight", playerId: A, weapon: "m1#1" }, 3, 6);
    expect(s.hordes).toEqual(["F6"]);
    s = play(s, { type: "fight", playerId: A, weapon: "m1#1" }, 4, 6);
    expect(s.players[A].deaths).toBe(1);
  });
});

describe("boxes and tents", () => {
  it("can open a box mid-move and walk on with the spaces left", () => {
    let s = started();
    s.players[A].pos = "E1";
    s.zombies = [];
    s = play(s, { type: "roll", playerId: A }, 2, 5);
    s = play(s, { type: "step", playerId: A, to: "E2" });
    expect(s.turn.phase).toBe("loot");
    expect(canPassBy(s, A)).toBe(true);
    s = play(s, { type: "loot", playerId: A }, 2);
    expect(s.openedBoxes).toEqual(["E2"]);
    expect(s.turn).toMatchObject({ phase: "move", stepsLeft: 2 });
    s = play(s, { type: "step", playerId: A, to: "E3" });
    expect(s.turn).toMatchObject({ phase: "move", stepsLeft: 1 });
  });

  it("drops a card first when a box mid-move fills the hands, then walks on", () => {
    let s = started();
    s.players[A].pos = "E1";
    s.zombies = [];
    s = play(s, { type: "roll", playerId: A }, 2, 5);
    s = play(s, { type: "step", playerId: A, to: "E2" });
    s = play(s, { type: "loot", playerId: A }, 5);
    expect(s.turn.phase).toBe("discard");
    s = play(s, { type: "discard", playerId: A, card: s.players[A].weapons[0] });
    expect(s.turn).toMatchObject({ phase: "move", stepsLeft: 2 });
  });

  it("fights the zombie after opening mid-move, then walks on", () => {
    let s = started();
    s.players[A].pos = "E1";
    s.zombies = ["F3"];
    s.players[A].weapons = ["m1#1"];
    s.players[A].weaponUses = { "m1#1": 0 };
    s = play(s, { type: "roll", playerId: A }, 2, 5);
    s = play(s, { type: "step", playerId: A, to: "E2" });
    s = play(s, { type: "loot", playerId: A }, 2);
    expect(s.turn.phase).toBe("combat");
    s = play(s, { type: "fight", playerId: A, weapon: "m1#1" }, 1, 6);
    expect(s.turn).toMatchObject({ phase: "move", stepsLeft: 2 });
  });

  it("can walk past a box mid-move without opening it", () => {
    let s = started();
    s.players[A].pos = "E1";
    s.zombies = [];
    s = play(s, { type: "roll", playerId: A }, 2, 5);
    s = play(s, { type: "step", playerId: A, to: "E2" });
    s = play(s, { type: "passBy", playerId: A });
    expect(s.turn).toMatchObject({ phase: "move", stepsLeft: 2 });
    expect(s.openedBoxes).toEqual([]);
    s = play(s, { type: "step", playerId: A, to: "E3" });
    expect(s.turn.phase).toBe("move");
  });

  it("cannot walk past a box on the last step", () => {
    let s = started();
    s.players[A].pos = "E1";
    s.zombies = [];
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "E2" });
    expect(canPassBy(s, A)).toBe(false);
    expect(() => play(s, { type: "passBy", playerId: A })).toThrow(RuleError);
  });

  it("opens the box before fighting a zombie next to it", () => {
    let s = started();
    s.players[A].pos = "E1";
    s.players[A].weapons = [];
    s.players[A].weaponUses = {};
    s.zombies = ["E3"];
    s.decks.weapon = ["ak47#1", ...s.decks.weapon.filter((c) => c !== "ak47#1")];
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "E2" });
    expect(s.turn.phase).toBe("loot");
    expect(s.players[A].deaths).toBe(0);
    s = play(s, { type: "loot", playerId: A }, 5);
    expect(s.players[A].weapons).toEqual(["ak47#1"]);
    expect(s.turn.phase).toBe("combat");
    expect(s.turn.threats[0]).toMatchObject({ kind: "zombie", cell: "E3" });
  });

  it("walking past a box next to a zombie still means fighting it", () => {
    let s = started();
    s.players[A].pos = "E1";
    s.zombies = ["F3"];
    s = play(s, { type: "roll", playerId: A }, 2, 5);
    s = play(s, { type: "step", playerId: A, to: "E2" });
    expect(s.turn.phase).toBe("loot");
    s = play(s, { type: "passBy", playerId: A });
    expect(s.turn.phase).toBe("combat");
    expect(s.openedBoxes).toEqual([]);
  });

  it("opening a box without a crowbar makes noise", () => {
    let s = started();
    s.players[A].pos = "E1";
    s.zombies = [];
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "E2" });
    expect(s.turn.phase).toBe("loot");
    const before = s.hordes;
    s = play(s, { type: "loot", playerId: A }, 2);
    expect(s.players[A].items).toHaveLength(1);
    expect(s.openedBoxes).toEqual(["E2"]);
    expect(s.hordes).not.toEqual(before);
  });

  it("a tent roll of 3 is a zombie fight", () => {
    let s = started();
    s.players[A].pos = "C1";
    s.zombies = [];
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "C2" });
    s = play(s, { type: "loot", playerId: A }, 3);
    expect(s.turn.phase).toBe("combat");
    expect(s.turn.threats[0].kind).toBe("tentZombie");
  });

  it("a second weapon must be discarded without a backpack", () => {
    let s = started();
    s.players[A].pos = "C1";
    s.zombies = [];
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "C2" });
    s = play(s, { type: "loot", playerId: A }, 4);
    expect(s.turn.phase).toBe("discard");
    s = play(s, { type: "discard", playerId: A, card: s.players[A].weapons[0] });
    expect(s.turn).toMatchObject({ playerId: B, phase: "roll" }); // nothing left to do
  });

  it("a tent roll of 6 gives a vehicle that must be used right away", () => {
    let s = started();
    s.players[A].pos = "C1";
    s.players[B].pos = "D2";
    s.zombies = ["C5"];
    s.hordes = [];
    s.decks.vehicle = ["pickup#1"];
    s = play(s, { type: "roll", playerId: A }, 2, 3);
    s = play(s, { type: "step", playerId: A, to: "C2" });
    s = play(s, { type: "loot", playerId: A }, 6);
    expect(s.turn.phase).toBe("vehicle");
    s = play(s, { type: "offerRide", playerId: A, to: B });
    s = play(s, { type: "respond", playerId: B, accept: true });
    expect(s.players[A].helpPoints).toBe(1);
    s = play(s, { type: "drive", playerId: A, to: "C3" });
    s = play(s, { type: "drive", playerId: A, to: "C4" });
    s = play(s, { type: "drive", playerId: A, to: "C5" }, 6, 6); // through the zombie, fails
    expect(s.players[A].infected).toBe(2);
    expect(s.players[B].infected).toBe(0);
    s = play(s, { type: "drive", playerId: A, to: "C6" });
    expect(s.players[B].pos).toBe("C6");
    expect(s.decks.vehicle).toEqual(["pickup#1"]);
  });
});

describe("help points and the end", () => {
  it("donating a card to a nearby survivor earns a help point", () => {
    let s = started();
    const card = s.players[A].weapons[0];
    s.players[B].weapons = [];
    s = play(s, { type: "give", playerId: A, to: B, card });
    expect(s.players[B].weapons).toEqual([card]);
    expect(s.players[A].helpPoints).toBe(1);
  });

  it("the walkie-talkie pulls a survivor up to the leader", () => {
    let s = started();
    s.zombies = [];
    s.hordes = [];
    s.players[A].items = ["walkie#1"];
    s.players[B].items = ["walkie#2"];
    s.players[B].pos = "F9";
    s = play(s, { type: "askWalkie", playerId: A, to: B });
    s = play(s, { type: "respond", playerId: B, accept: true });
    expect(s.players[A].pos).toBe("F9");
    expect(s.players[B].helpPoints).toBe(1);
    expect(s.turn.phase).toBe("roll");
  });

  it("nobody respawns after someone is safe; most help points wins", () => {
    let s = started();
    s.players[A].pos = "D12";
    s.players[B].helpPoints = 3;
    s.zombies = [];
    s.hordes = [];
    s = play(s, { type: "roll", playerId: A }, 1, 2);
    s = play(s, { type: "step", playerId: A, to: SAFE });
    s.players[B].pos = "F12";
    s = play(s, { type: "roll", playerId: B }, 1, 2);
    s = play(s, { type: "step", playerId: B, to: SAFE });
    expect(s.status).toBe("finished");
    expect(s.winnerId).toBe(B);
  });
});

describe("thrown dice (dice feed)", () => {
  it("uses the thrown values instead of the RNG and keeps the replay", () => {
    const s = apply(started(), { type: "roll", playerId: A, dice: [5, 2], replays: ["r1"] }, dice(1, 1));
    expect(s.turn.stepsLeft).toBe(3);
    expect(s.lastRoll).toMatchObject({ dice: [5, 2], purpose: "move", replays: ["r1"] });
  });

  it("asks for the dice it needs before anything is thrown", () => {
    try {
      apply(started(), { type: "roll", playerId: A, dice: [] });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(NeedDice);
      expect(e).toMatchObject({ count: 2, purpose: "move" });
    }
  });

  it("asks for another throw after doubles", () => {
    expect(() => apply(started(), { type: "roll", playerId: A, dice: [4, 4] })).toThrow(NeedDice);
    const s = apply(started(), { type: "roll", playerId: A, dice: [4, 4, 6, 1] });
    expect(s.turn.stepsLeft).toBe(5);
  });

  it("rejects extra or impossible dice", () => {
    expect(() => apply(started(), { type: "roll", playerId: A, dice: [5, 2, 3] })).toThrow(RuleError);
    expect(() => apply(started(), { type: "roll", playerId: A, dice: [7, 2] })).toThrow(RuleError);
  });
});
