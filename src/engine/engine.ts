import {
  BOXES, COLUMNS, HORDE_SPAWNS, SAFE, TENTS, ZOMBIE_SPAWNS,
  cell, distance, forwardOrSideways, neighbours, parse, progress,
  type Cell, type Position,
} from "./board";
import { allCards, def, vehicle, weapon, type CardId, type CardKind } from "./cards";
import { die, shuffle, type Rng } from "./rng";
import {
  MAX_PLAYERS, PLAYER_COLORS,
  type Action, type GameState, type Phase, type Player, type PlayerColor, type Threat, type Turn,
} from "./types";

export class RuleError extends Error {}

/**
 * Thrown when an action supplies thrown dice but needs more than it was given.
 * The caller throws `count` more dice and tries again with the longer list.
 */
export class NeedDice extends Error {
  constructor(readonly count: number, readonly purpose: string) {
    super("needDice");
  }
}

/** Dice still to be used by the action being applied (null: roll with the RNG). */
let feed: number[] | null = null;

const fail = (code: string): never => {
  throw new RuleError(code);
};

function freshTurn(playerId: string, phase: Phase): Turn {
  return {
    playerId, phase, pending: [], stepsLeft: 0, visited: [], threats: [], hidden: [],
    resume: "actions", vehicle: null, offer: null, usedWalkie: false,
  };
}

function newPlayer(id: string, name: string, color: PlayerColor): Player {
  return {
    id, name, color, column: null, pos: null, status: "alive", helpPoints: 0,
    items: [], weapons: [], weaponUses: {}, infected: 0, searchedTents: [],
    safeOrder: 0, initRolls: [], deaths: 0,
  };
}

export function newGame(hostId: string, hostName: string, color: PlayerColor, rng: Rng = Math.random): GameState {
  return {
    status: "lobby",
    hostId,
    players: { [hostId]: newPlayer(hostId, hostName, color) },
    order: [hostId],
    zombies: [...ZOMBIE_SPAWNS],
    hordes: [...HORDE_SPAWNS],
    openedBoxes: [],
    decks: {
      item: shuffle(allCards("item"), rng),
      weapon: shuffle(allCards("weapon"), rng),
      vehicle: shuffle(allCards("vehicle"), rng),
    },
    turn: freshTurn(hostId, "initRoll"),
    round: 0,
    safeCount: 0,
    winnerId: null,
    lastRoll: null,
    log: [],
  };
}

// ---------------------------------------------------------------- helpers

function log(s: GameState, key: string, params: Record<string, string | number> = {}) {
  s.log.push({ key, params });
  if (s.log.length > 150) s.log.splice(0, s.log.length - 150);
}

function rollDice(s: GameState, rng: Rng, playerId: string, count: number, purpose: string): number[] {
  let dice: number[];
  if (feed) {
    if (feed.length < count) throw new NeedDice(count, purpose);
    dice = feed.splice(0, count);
  } else dice = Array.from({ length: count }, () => die(rng));
  s.lastRoll = { playerId, dice, purpose, n: (s.lastRoll?.n ?? 0) + 1 };
  return dice;
}

const lowest = (dice: number[]) => Math.min(...dice);

export const current = (s: GameState): Player => s.players[s.turn.playerId];

export const hasItem = (p: Player, key: string) => p.items.some((c) => c.startsWith(key + "#"));

export const weaponLimit = (p: Player) => (hasItem(p, "backpack") ? 2 : 1);
export const ITEM_LIMIT = 2;

const isCell = (p: Position | null): p is Cell => p !== null && p !== SAFE;

function occupiedByMonster(s: GameState, c: Cell) {
  return s.zombies.includes(c) || s.hordes.includes(c);
}

function returnCard(s: GameState, id: CardId) {
  s.decks[def(id).kind].push(id); // back to the bottom of its pack
}

function removeFrom<T>(arr: T[], v: T) {
  const i = arr.indexOf(v);
  if (i >= 0) arr.splice(i, 1);
}

function drawCard(s: GameState, p: Player, kind: CardKind): CardId | null {
  const id = s.decks[kind].shift();
  if (!id) {
    log(s, "deckEmpty", { player: p.id, kind });
    return null;
  }
  if (kind === "item") p.items.push(id);
  if (kind === "weapon") {
    p.weapons.push(id);
    p.weaponUses[id] = 0;
  }
  log(s, "draw", { player: p.id, card: id });
  return id;
}

function mustBeCurrent(s: GameState, a: Action, ...phases: Phase[]) {
  if (s.status !== "playing" && s.status !== "setup") fail("notPlaying");
  if (s.turn.playerId !== a.playerId) fail("notYourTurn");
  if (phases.length && !phases.includes(s.turn.phase)) fail("wrongPhase");
}

function overLimit(p: Player) {
  return p.items.length > ITEM_LIMIT || p.weapons.length > weaponLimit(p);
}

// ---------------------------------------------------------------- queries for the UI

export function legalSteps(s: GameState, playerId: string): Position[] {
  const p = s.players[playerId];
  if (s.turn.phase !== "move" || s.turn.playerId !== playerId || !isCell(p.pos)) return [];
  return forwardOrSideways(p.pos).filter(
    (to) => to === SAFE || (!occupiedByMonster(s, to) && !s.turn.visited.includes(to)),
  );
}

/** Whether the player on an unopened box or tent may walk on without opening it. */
export function canPassBy(s: GameState, playerId: string): boolean {
  const p = s.players[playerId];
  if (s.turn.phase !== "loot" || s.turn.playerId !== playerId) return false;
  return s.turn.stepsLeft > 0 && legalStepsRaw(s, p).length > 0;
}

export function legalDrives(s: GameState, playerId: string): Position[] {
  const p = s.players[playerId];
  const v = s.turn.vehicle;
  if (s.turn.phase !== "vehicle" || s.turn.playerId !== playerId || !v || !isCell(p.pos)) return [];
  return forwardOrSideways(p.pos).filter((to) => {
    if (to === SAFE) return true;
    if (s.hordes.includes(to) || v.visited.includes(to)) return false;
    // You may drive through a zombie, but not stop on it.
    if (s.zombies.includes(to) && v.stepsLeft <= 1) return false;
    return true;
  });
}

/** Survivors within one space (diagonals count) of the given player. */
export function playersNear(s: GameState, playerId: string): Player[] {
  const p = s.players[playerId];
  if (!isCell(p.pos)) return [];
  return s.order
    .map((id) => s.players[id])
    .filter((o) => o.id !== p.id && o.status === "alive" && isCell(o.pos) && distance(o.pos, p.pos as Cell) <= 1);
}

export function rideCandidates(s: GameState, playerId: string): Player[] {
  const v = s.turn.vehicle;
  if (!v || s.turn.phase !== "vehicle" || s.turn.playerId !== playerId) return [];
  if (v.stepsLeft !== vehicle(v.card).spaces) return []; // only before driving off
  if (v.passengers.length >= vehicle(v.card).seats) return [];
  return playersNear(s, playerId).filter((o) => !v.passengers.includes(o.id));
}

export function walkieTargets(s: GameState, playerId: string): Player[] {
  const p = s.players[playerId];
  if (s.turn.playerId !== playerId || s.turn.usedWalkie || !hasItem(p, "walkie")) return [];
  if (!["roll", "actions"].includes(s.turn.phase)) return [];
  return s.order
    .map((id) => s.players[id])
    .filter(
      (o) => o.id !== p.id && o.status !== "dead" && hasItem(o, "walkie") && progress(o.pos) > progress(p.pos),
    );
}

/**
 * Whether the current player still has an optional action to take in the "actions" phase:
 * heal with First Aid, call for a Walkie-talkie lift, or give or trade a card with a survivor nearby.
 * When none is left the turn ends by itself.
 */
export function hasOptionalActions(s: GameState, playerId: string): boolean {
  const p = s.players[playerId];
  if (p.infected && hasItem(p, "firstAid")) return true;
  if (walkieTargets(s, playerId).length) return true;
  const mine = [...p.items, ...p.weapons];
  return playersNear(s, playerId).some((o) => {
    const theirs = [...o.items, ...o.weapons];
    if (mine.some((c) => fitsAfter(o, c, null))) return true;
    return mine.some((give) => theirs.some((take) => fitsAfter(p, take, give) && fitsAfter(o, give, take)));
  });
}

function fitsAfter(p: Player, gain: CardId | null, lose: CardId | null) {
  const items = [...p.items];
  const weapons = [...p.weapons];
  if (lose) {
    removeFrom(items, lose);
    removeFrom(weapons, lose);
  }
  if (gain) (def(gain).kind === "item" ? items : weapons).push(gain);
  const backpack = items.some((c) => c.startsWith("backpack#"));
  return items.length <= ITEM_LIMIT && weapons.length <= (backpack ? 2 : 1);
}

// ---------------------------------------------------------------- turn flow

function beginTurn(s: GameState, playerId: string) {
  if (s.turn.vehicle) returnCard(s, s.turn.vehicle.card); // turn ended mid-drive (death)
  s.turn = freshTurn(playerId, "roll");
  const p = s.players[playerId];
  if (p.infected > 0) {
    p.infected -= 1;
    if (p.infected === 0) {
      log(s, "infectionDeath", { player: p.id });
      kill(s, p);
      return;
    }
    log(s, "infectionWarning", { player: p.id });
  }
  s.turn.resume = "roll";
  addAdjacentThreats(s, p);
  resolveThreats(s);
}

function nextTurn(s: GameState) {
  if (!s.order.some((id) => s.players[id].status === "alive")) return finish(s);
  const n = s.order.length;
  const start = s.order.indexOf(s.turn.playerId);
  let wrapped = false;
  for (let i = 1; i <= n; i++) {
    if (!wrapped && start + i >= n) {
      wrapped = true;
      s.round += 1;
    }
    const id = s.order[(start + i) % n];
    if (s.players[id].status === "alive") return beginTurn(s, id);
  }
}

function finish(s: GameState) {
  if (s.turn.vehicle) returnCard(s, s.turn.vehicle.card);
  s.turn.vehicle = null;
  s.status = "finished";
  const ranked = s.order
    .map((id) => s.players[id])
    .filter((p) => p.status === "safe")
    .sort((a, b) => b.helpPoints - a.helpPoints || a.safeOrder - b.safeOrder);
  s.winnerId = ranked[0]?.id ?? null;
  log(s, "gameOver", { winner: s.winnerId ?? "" });
}

function kill(s: GameState, p: Player) {
  for (const c of [...p.items, ...p.weapons]) returnCard(s, c);
  p.items = [];
  p.weapons = [];
  p.weaponUses = {};
  p.infected = 0;
  p.deaths += 1;
  if (s.safeCount === 0) {
    // Nobody is safe yet: the survivor restarts from the beginning.
    p.pos = cell(p.column ?? 0, 0);
    p.searchedTents = [];
    log(s, "respawn", { player: p.id });
  } else {
    p.status = "dead";
    p.pos = null;
    log(s, "dead", { player: p.id });
  }
  if (s.turn.playerId === p.id) nextTurn(s);
}

function reachSafeHouse(s: GameState, p: Player) {
  p.pos = SAFE;
  p.status = "safe";
  p.infected = 0;
  p.safeOrder = ++s.safeCount;
  log(s, "safe", { player: p.id, order: p.safeOrder });
}

function addAdjacentThreats(s: GameState, p: Player) {
  if (!isCell(p.pos) || p.status !== "alive") return;
  for (const z of s.zombies)
    if (distance(z, p.pos) <= 1 && !s.turn.hidden.includes(z) && !s.turn.threats.some((t) => t.cell === z))
      s.turn.threats.push({ kind: "zombie", cell: z });
  for (const h of s.hordes)
    if (distance(h, p.pos) <= 1 && !s.turn.threats.some((t) => t.cell === h))
      s.turn.threats.push({ kind: "horde", cell: h });
}

function threatStillThere(s: GameState, p: Player, t: Threat) {
  if (t.kind === "tentZombie") return true;
  const list = t.kind === "zombie" ? s.zombies : s.hordes;
  return list.includes(t.cell) && isCell(p.pos) && distance(t.cell, p.pos) <= 1;
}

/** Faces pending threats; when none are left, continues with turn.resume. */
function resolveThreats(s: GameState) {
  const p = current(s);
  s.turn.threats = s.turn.threats.filter((t) => threatStillThere(s, p, t));
  const t = s.turn.threats[0];
  if (!t) return proceed(s);
  const canHide = t.kind !== "horde" && hasItem(p, "map");
  if (p.weapons.length === 0 && !canHide) {
    log(s, t.kind === "horde" ? "hordeKillsUnarmed" : "zombieKillsUnarmed", { player: p.id });
    return kill(s, p);
  }
  s.turn.phase = "combat";
}

function proceed(s: GameState) {
  const p = current(s);
  switch (s.turn.resume) {
    case "move":
      if (overLimit(p)) s.turn.phase = "discard";
      else if (s.turn.stepsLeft > 0 && legalStepsRaw(s, p).length > 0) s.turn.phase = "move";
      else afterMove(s);
      return;
    case "vehicle":
      s.turn.phase = "vehicle";
      if (s.turn.vehicle && s.turn.vehicle.stepsLeft === 0) park(s);
      return;
    case "roll":
      s.turn.phase = "roll";
      return;
    default:
      // "actions": over the carry limit means discarding first.
      s.turn.phase = overLimit(p) ? "discard" : "actions";
      s.turn.resume = "actions";
      endTurnIfNothingLeft(s);
  }
}

function endTurnIfNothingLeft(s: GameState) {
  if (s.status !== "playing" || s.turn.phase !== "actions") return;
  if (hasOptionalActions(s, s.turn.playerId)) return;
  log(s, "autoEnd", { player: s.turn.playerId });
  nextTurn(s);
}

function legalStepsRaw(s: GameState, p: Player) {
  const phase = s.turn.phase;
  s.turn.phase = "move";
  const out = legalSteps(s, p.id);
  s.turn.phase = phase;
  return out;
}

function lootableHere(s: GameState, p: Player) {
  if (!isCell(p.pos)) return false;
  const here = p.pos;
  return (BOXES.includes(here) && !s.openedBoxes.includes(here)) || (TENTS.includes(here) && !p.searchedTents.includes(here));
}

function afterMove(s: GameState) {
  const p = current(s);
  if (lootableHere(s, p)) s.turn.phase = "loot";
  else {
    s.turn.resume = "actions";
    proceed(s);
  }
}

function soundPenalty(s: GameState, p: Player) {
  log(s, "sound", { player: p.id });
  if (!isCell(p.pos)) return;
  const target = p.pos;
  // Hordes move one at a time so two never end up on the same space.
  s.hordes.forEach((h, i) => {
    if (distance(h, target) <= 1) return;
    let best = h;
    for (const n of neighbours(h)) {
      if (n === target || occupiedByMonster(s, n)) continue;
      const better =
        distance(n, target) < distance(best, target) ||
        (distance(n, target) === distance(best, target) && euclid(n, target) < euclid(best, target));
      if (better) best = n;
    }
    if (best !== h) {
      s.hordes[i] = best;
      log(s, "hordeMoves", { from: h, to: best });
    }
  });
  addAdjacentThreats(s, p);
}

function euclid(a: Cell, b: Cell) {
  const p = parse(a);
  const q = parse(b);
  return (p.col - q.col) ** 2 + (p.row - q.row) ** 2;
}

function infect(s: GameState, p: Player) {
  if (p.infected === 0) p.infected = 2;
  log(s, "infected", { player: p.id });
}

function startVehicle(s: GameState, p: Player, card: CardId) {
  const v = vehicle(card);
  s.turn.vehicle = { card, stepsLeft: v.spaces, passengers: [], visited: [p.pos as Cell] };
  s.turn.resume = "vehicle";
  s.turn.phase = "vehicle";
  if (v.motorized) {
    soundPenalty(s, p);
    resolveThreats(s);
  }
}

function park(s: GameState) {
  const p = current(s);
  const v = s.turn.vehicle!;
  returnCard(s, v.card); // vehicles are used once
  log(s, "park", { player: p.id, card: v.card });
  s.turn.vehicle = null;
  s.turn.resume = "actions";
  addAdjacentThreats(s, p);
  resolveThreats(s);
}

function useWeapon(s: GameState, p: Player, id: CardId) {
  p.weaponUses[id] = (p.weaponUses[id] ?? 0) + 1;
  if (p.weaponUses[id] >= 2) {
    removeFrom(p.weapons, id);
    delete p.weaponUses[id];
    returnCard(s, id);
    log(s, "weaponWornOut", { player: p.id, card: id });
  }
}

// ---------------------------------------------------------------- reducer

/**
 * Applies an action to a copy of the state. Throws RuleError when illegal.
 * With `a.dice` (thrown physics dice) those values are used instead of the RNG;
 * NeedDice means more dice must be thrown first.
 */
export function apply(prev: GameState, a: Action, rng: Rng = Math.random): GameState {
  if (a.dice) {
    if (a.dice.length > 24 || !a.dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6)) fail("badDice");
    if (a.replays && (a.replays.length > 8 || a.replays.some((r) => typeof r !== "string" || r.length > 30000))) fail("badDice");
  }
  feed = a.dice ? [...a.dice] : null;
  try {
    const rollsBefore = prev.lastRoll?.n ?? 0;
    const s = applyAction(prev, a, rng);
    if (feed && feed.length) fail("extraDice");
    if (a.replays && s.lastRoll && s.lastRoll.n !== rollsBefore) s.lastRoll.replays = a.replays;
    return s;
  } finally {
    feed = null;
  }
}

function applyAction(prev: GameState, a: Action, rng: Rng): GameState {
  const s: GameState = structuredClone(prev);
  const p = s.players[a.playerId];
  if (!p && a.type !== "join") fail("notInGame");

  switch (a.type) {
    case "join": {
      if (s.status !== "lobby") fail("alreadyStarted");
      if (p) return s;
      if (s.order.length >= MAX_PLAYERS) fail("roomFull");
      const taken = s.order.map((id) => s.players[id].color);
      const color = taken.includes(a.color) ? PLAYER_COLORS.find((c) => !taken.includes(c))! : a.color;
      s.players[a.playerId] = newPlayer(a.playerId, a.name.slice(0, 20) || "Survivor", color);
      s.order.push(a.playerId);
      return s;
    }

    case "setColor": {
      if (s.status !== "lobby") fail("alreadyStarted");
      if (s.order.some((id) => id !== p.id && s.players[id].color === a.color)) fail("colorTaken");
      p.color = a.color;
      return s;
    }

    case "leave": {
      if (s.status === "lobby") {
        delete s.players[p.id];
        removeFrom(s.order, p.id);
        if (s.hostId === p.id && s.order.length) s.hostId = s.order[0];
        return s;
      }
      if (p.status === "alive") {
        for (const c of [...p.items, ...p.weapons]) returnCard(s, c);
        p.items = [];
        p.weapons = [];
        p.status = "dead";
        p.pos = null;
        log(s, "left", { player: p.id });
        if (s.status === "playing" && s.turn.playerId === p.id) nextTurn(s);
        else if (s.status === "playing" && !s.order.some((id) => s.players[id].status === "alive")) finish(s);
      }
      if (s.hostId === p.id) s.hostId = s.order.find((id) => s.players[id].status !== "dead") ?? s.hostId;
      return s;
    }

    case "start": {
      if (s.status !== "lobby") fail("alreadyStarted");
      if (a.playerId !== s.hostId) fail("notHost");
      s.status = "setup";
      s.turn = freshTurn(s.order[0], "initRoll");
      s.turn.pending = [...s.order];
      log(s, "started");
      return s;
    }

    case "initRoll": {
      if (s.status !== "setup" || s.turn.phase !== "initRoll") fail("wrongPhase");
      if (s.turn.pending[0] !== p.id) fail("notYourTurn");
      const [d] = rollDice(s, rng, p.id, 1, "init");
      p.initRolls.push(d);
      log(s, "initRoll", { player: p.id, value: d });
      s.turn.pending.shift();
      if (s.turn.pending.length === 0) {
        // Players with identical rolls roll again.
        const key = (id: string) => s.players[id].initRolls.join(",");
        const tied = s.order.filter((id) => s.order.some((o) => o !== id && key(o) === key(id)));
        if (tied.length) {
          s.turn.pending = tied;
          log(s, "initTie");
        } else {
          const cmp = (x: number[], y: number[]) => {
            for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
            return 0;
          };
          s.order.sort((x, y) => cmp(s.players[x].initRolls, s.players[y].initRolls));
          s.turn = freshTurn(s.order[0], "chooseColumn");
        }
      }
      if (s.turn.pending.length) s.turn.playerId = s.turn.pending[0];
      return s;
    }

    case "chooseColumn": {
      mustBeCurrent(s, a, "chooseColumn");
      if (!(a.column >= 0 && a.column < COLUMNS.length)) fail("badColumn");
      if (s.order.some((id) => s.players[id].column === a.column)) fail("columnTaken");
      p.column = a.column;
      p.pos = cell(a.column, 0);
      // PDF "Start" 2: the starting card comes from the weapons pack.
      drawCard(s, p, "weapon");
      const next = s.order[s.order.indexOf(p.id) + 1];
      if (next) s.turn = freshTurn(next, "chooseColumn");
      else {
        s.status = "playing";
        s.round = 1;
        beginTurn(s, s.order[0]);
      }
      return s;
    }

    case "roll": {
      mustBeCurrent(s, a, "roll");
      let dice = rollDice(s, rng, p.id, 2, "move");
      while (dice[0] === dice[1]) {
        log(s, "doubles", { player: p.id, value: dice[0] });
        dice = rollDice(s, rng, p.id, 2, "move");
      }
      const steps = Math.abs(dice[0] - dice[1]);
      log(s, "rolled", { player: p.id, a: dice[0], b: dice[1], steps });
      s.turn.stepsLeft = steps;
      s.turn.visited = [p.pos as Cell];
      s.turn.resume = "move";
      proceed(s);
      return s;
    }

    case "step": {
      mustBeCurrent(s, a, "move");
      if (!legalSteps(s, p.id).includes(a.to)) fail("illegalStep");
      s.turn.stepsLeft -= 1;
      if (a.to === SAFE) {
        reachSafeHouse(s, p);
        nextTurn(s);
        return s;
      }
      p.pos = a.to;
      s.turn.visited.push(a.to);
      s.turn.resume = "move";
      addAdjacentThreats(s, p);
      // A box or tent comes before any fight: open it first, or walk on and fight.
      if (lootableHere(s, p)) s.turn.phase = "loot";
      else resolveThreats(s);
      return s;
    }

    case "passBy": {
      mustBeCurrent(s, a, "loot");
      if (!canPassBy(s, p.id)) fail("mustOpen");
      s.turn.resume = "move";
      resolveThreats(s);
      return s;
    }

    case "fight": {
      mustBeCurrent(s, a, "combat");
      if (!p.weapons.includes(a.weapon)) fail("noSuchWeapon");
      const t = s.turn.threats[0];
      const w = weapon(a.weapon);
      const dice = rollDice(s, rng, p.id, 2, "fight");
      useWeapon(s, p, a.weapon);
      if (t.kind === "horde") {
        if (w.horde > 0 && lowest(dice) <= w.horde) {
          removeFrom(s.hordes, t.cell);
          log(s, "hordeKilled", { player: p.id, card: a.weapon });
        } else {
          log(s, "hordeWins", { player: p.id, card: a.weapon });
          kill(s, p);
          return s;
        }
      } else {
        const hit = lowest(dice) <= w.zombie;
        if (!hit && !w.firearm) {
          log(s, "meleeMiss", { player: p.id, card: a.weapon });
          kill(s, p);
          return s;
        }
        if (t.kind === "zombie") removeFrom(s.zombies, t.cell);
        log(s, "zombieKilled", { player: p.id, card: a.weapon });
        if (!hit) infect(s, p);
      }
      s.turn.threats.shift();
      if (w.loud) soundPenalty(s, p);
      resolveThreats(s);
      return s;
    }

    case "useMap": {
      mustBeCurrent(s, a, "combat");
      const t = s.turn.threats[0];
      if (t.kind === "horde") fail("mapUselessOnHorde");
      const map = p.items.find((c) => c.startsWith("map#")) ?? fail("noMap");
      removeFrom(p.items, map);
      returnCard(s, map);
      if (t.kind === "zombie") s.turn.hidden.push(t.cell);
      s.turn.threats.shift();
      log(s, "hid", { player: p.id });
      resolveThreats(s);
      return s;
    }

    case "loot": {
      mustBeCurrent(s, a, "loot");
      const here = p.pos as Cell;
      // The survivor keeps the spaces left and walks on afterwards (Rafael, 2026-12-21).
      s.turn.resume = s.turn.stepsLeft > 0 ? "move" : "actions";
      if (BOXES.includes(here) && !s.openedBoxes.includes(here)) {
        s.openedBoxes.push(here);
        const [d] = rollDice(s, rng, p.id, 1, "box");
        log(s, "openBox", { player: p.id, value: d });
        drawCard(s, p, d <= 3 ? "item" : "weapon");
        if (!hasItem(p, "crowbar")) soundPenalty(s, p);
        resolveThreats(s);
        return s;
      }
      p.searchedTents.push(here);
      const [d] = rollDice(s, rng, p.id, 1, "tent");
      log(s, "searchTent", { player: p.id, value: d });
      if (d <= 2) drawCard(s, p, "item");
      else if (d === 3) s.turn.threats.unshift({ kind: "tentZombie", cell: here });
      else if (d <= 5) drawCard(s, p, "weapon");
      else {
        const v = drawCard(s, p, "vehicle");
        if (v) {
          startVehicle(s, p, v);
          return s;
        }
      }
      resolveThreats(s);
      return s;
    }

    case "discard": {
      mustBeCurrent(s, a, "discard");
      if (!p.items.includes(a.card) && !p.weapons.includes(a.card)) fail("noSuchCard");
      removeFrom(p.items, a.card);
      removeFrom(p.weapons, a.card);
      delete p.weaponUses[a.card];
      returnCard(s, a.card);
      log(s, "discard", { player: p.id, card: a.card });
      proceed(s);
      return s;
    }

    case "useFirstAid": {
      mustBeCurrent(s, a);
      if (s.turn.phase === "offer") fail("wrongPhase");
      if (!p.infected) fail("notInfected");
      const kit = p.items.find((c) => c.startsWith("firstAid#")) ?? fail("noFirstAid");
      removeFrom(p.items, kit);
      returnCard(s, kit);
      p.infected = 0;
      log(s, "healed", { player: p.id });
      if (s.turn.phase === "discard") proceed(s);
      else endTurnIfNothingLeft(s);
      return s;
    }

    case "give": {
      mustBeCurrent(s, a, "roll", "actions");
      const to = s.players[a.to];
      if (!to || !playersNear(s, p.id).includes(to)) fail("tooFar");
      if (!p.items.includes(a.card) && !p.weapons.includes(a.card)) fail("noSuchCard");
      if (!fitsAfter(to, a.card, null)) fail("theirHandsFull");
      const isWeapon = p.weapons.includes(a.card);
      removeFrom(p.items, a.card);
      removeFrom(p.weapons, a.card);
      if (isWeapon) {
        to.weapons.push(a.card);
        to.weaponUses[a.card] = p.weaponUses[a.card] ?? 0;
        delete p.weaponUses[a.card];
      } else to.items.push(a.card);
      p.helpPoints += 1;
      log(s, "gave", { player: p.id, to: to.id, card: a.card });
      if (s.turn.phase === "actions") proceed(s);
      return s;
    }

    case "offerTrade": {
      mustBeCurrent(s, a, "roll", "actions");
      const to = s.players[a.to];
      if (!to || !playersNear(s, p.id).includes(to)) fail("tooFar");
      const mine = [...p.items, ...p.weapons];
      const theirs = [...to.items, ...to.weapons];
      if (!mine.includes(a.give) || !theirs.includes(a.take)) fail("noSuchCard");
      if (!fitsAfter(p, a.take, a.give) || !fitsAfter(to, a.give, a.take)) fail("handsFull");
      s.turn.offer = { type: "trade", from: p.id, to: to.id, give: a.give, take: a.take };
      s.turn.resume = s.turn.phase;
      s.turn.phase = "offer";
      return s;
    }

    case "offerRide": {
      mustBeCurrent(s, a, "vehicle");
      if (!rideCandidates(s, p.id).some((o) => o.id === a.to)) fail("cannotRide");
      s.turn.offer = { type: "ride", from: p.id, to: a.to };
      s.turn.resume = "vehicle";
      s.turn.phase = "offer";
      return s;
    }

    case "askWalkie": {
      mustBeCurrent(s, a, "roll", "actions");
      if (!walkieTargets(s, p.id).some((o) => o.id === a.to)) fail("cannotWalkie");
      s.turn.offer = { type: "walkie", from: p.id, to: a.to };
      s.turn.resume = s.turn.phase;
      s.turn.phase = "offer";
      return s;
    }

    case "respond": {
      const o = s.turn.offer;
      if (s.turn.phase !== "offer" || !o || o.to !== p.id) return fail("noOffer");
      const from = s.players[o.from];
      s.turn.offer = null;
      s.turn.phase = s.turn.resume;
      log(s, a.accept ? "accepted" : "declined", { player: p.id, type: o.type });
      if (!a.accept) {
        endTurnIfNothingLeft(s);
        return s;
      }
      if (o.type === "ride") {
        s.turn.vehicle!.passengers.push(p.id);
        from.helpPoints += 1;
      } else if (o.type === "trade") {
        for (const [x, y, give, take] of [[from, p, o.give, o.take], [p, from, o.take, o.give]] as const) {
          removeFrom(x.items, give);
          removeFrom(x.weapons, give);
          if (def(take).kind === "item") x.items.push(take);
          else {
            x.weapons.push(take);
            x.weaponUses[take] = y.weaponUses[take] ?? 0;
          }
        }
        delete from.weaponUses[o.give];
        delete p.weaponUses[o.take];
        endTurnIfNothingLeft(s);
      } else if (o.type === "walkie") {
        p.helpPoints += 1;
        s.turn.usedWalkie = true;
        if (p.pos === SAFE) {
          reachSafeHouse(s, from);
          nextTurn(s);
          return s;
        }
        from.pos = p.pos;
        addAdjacentThreats(s, from);
        resolveThreats(s);
      }
      return s;
    }

    case "drive": {
      mustBeCurrent(s, a, "vehicle");
      if (!legalDrives(s, p.id).includes(a.to)) fail("illegalDrive");
      const v = s.turn.vehicle!;
      const vd = vehicle(v.card);
      v.stepsLeft -= 1;
      const riders = [p, ...v.passengers.map((id) => s.players[id])];
      if (a.to === SAFE) {
        returnCard(s, v.card);
        s.turn.vehicle = null;
        for (const r of riders) reachSafeHouse(s, r);
        nextTurn(s);
        return s;
      }
      if (s.zombies.includes(a.to)) {
        const dice = rollDice(s, rng, p.id, 2, "pass");
        if (lowest(dice) <= vd.pass) log(s, "passedZombie", { player: p.id });
        else infect(s, p); // passengers cannot be infected
      }
      for (const r of riders) r.pos = a.to;
      v.visited.push(a.to);
      if (v.stepsLeft === 0) park(s);
      return s;
    }

    case "park": {
      mustBeCurrent(s, a, "vehicle");
      park(s);
      return s;
    }

    case "endTurn": {
      mustBeCurrent(s, a, "actions");
      nextTurn(s);
      return s;
    }
  }
}
