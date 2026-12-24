import type { Cell, Position } from "./board";
import type { CardId, CardKind } from "./cards";

export const PLAYER_COLORS = ["red", "blue", "green", "yellow", "purple"] as const;
export type PlayerColor = (typeof PLAYER_COLORS)[number];
export const MAX_PLAYERS = 5;

export type PlayerStatus = "alive" | "safe" | "dead";

export interface Player {
  id: string;
  name: string;
  color: PlayerColor;
  /** Chosen start column (0-8), null until chosen. */
  column: number | null;
  pos: Position | null;
  status: PlayerStatus;
  helpPoints: number;
  items: CardId[];
  weapons: CardId[];
  /** How many times each held weapon was used (weapons last 2 uses). */
  weaponUses: Record<CardId, number>;
  /** Turns left before dying of infection; 0 = not infected. */
  infected: number;
  /** Tents searched in the current life. */
  searchedTents: Cell[];
  /** Order of arrival at the Safe House (1 = first). */
  safeOrder: number;
  /** Rolls made in the opening roll (more than one after ties). */
  initRolls: number[];
  deaths: number;
}

export type Threat =
  | { kind: "zombie"; cell: Cell } // a zombie on the board
  | { kind: "tentZombie"; cell: Cell } // a zombie found inside a tent (roll of 3)
  | { kind: "horde"; cell: Cell };

export type Offer =
  | { type: "ride"; from: string; to: string }
  | { type: "trade"; from: string; to: string; give: CardId; take: CardId }
  | { type: "walkie"; from: string; to: string };

export type Phase =
  | "initRoll" // everyone rolls one die for turn order
  | "chooseColumn" // in order, each player picks a start column
  | "roll" // current player rolls two dice to move
  | "move" // current player steps one space at a time
  | "combat" // current player must face threats[0]
  | "loot" // current player opens the box / searches the tent here, or walks on if steps are left
  | "vehicle" // current player drives a vehicle just found
  | "discard" // current player is over the carry limit
  | "offer" // waiting for offer.to to accept or decline
  | "actions"; // optional actions, then End turn

export interface Turn {
  playerId: string;
  phase: Phase;
  /** Players still to roll in the opening roll. */
  pending: string[];
  stepsLeft: number;
  visited: Cell[];
  threats: Threat[];
  /** Zombies the player hid from with a Map this turn. */
  hidden: Cell[];
  /** Phase to go back to when combat / discard / offer ends. */
  resume: Phase;
  vehicle: { card: CardId; stepsLeft: number; passengers: string[]; visited: Cell[] } | null;
  offer: Offer | null;
  usedWalkie: boolean;
}

export interface RollInfo {
  playerId: string;
  dice: number[];
  /** What the roll was for, e.g. "move", "box", "tent", "fight", "pass". */
  purpose: string;
  /** Counter so clients can animate each roll once. */
  n: number;
  /** Recorded throws (from DiceFeed.replays) for this action, played back by other players. */
  replays?: string[];
}

export interface LogEntry {
  key: string;
  params: Record<string, string | number>;
}

export type GameStatus = "lobby" | "setup" | "playing" | "finished";

export interface GameState {
  status: GameStatus;
  hostId: string;
  players: Record<string, Player>;
  /** Join order in the lobby; turn order once the opening roll is done. */
  order: string[];
  zombies: Cell[];
  hordes: Cell[];
  openedBoxes: Cell[];
  decks: Record<CardKind, CardId[]>;
  turn: Turn;
  round: number;
  safeCount: number;
  winnerId: string | null;
  lastRoll: RollInfo | null;
  log: LogEntry[];
}

/**
 * Thrown physics dice (like Dream Card Game): the faces that landed up, in throw order,
 * and one recorded replay per throw so other players watch the same throw.
 * Without `dice` the engine rolls with its RNG (bots, tests).
 */
export interface DiceFeed {
  dice?: number[];
  replays?: string[];
}

export type Action = DiceFeed & (
  | { type: "join"; playerId: string; name: string; color: PlayerColor }
  | { type: "leave"; playerId: string }
  | { type: "setColor"; playerId: string; color: PlayerColor }
  | { type: "start"; playerId: string }
  | { type: "initRoll"; playerId: string }
  | { type: "chooseColumn"; playerId: string; column: number }
  | { type: "roll"; playerId: string }
  | { type: "step"; playerId: string; to: Position }
  | { type: "fight"; playerId: string; weapon: CardId }
  | { type: "useMap"; playerId: string }
  | { type: "loot"; playerId: string }
  | { type: "passBy"; playerId: string }
  | { type: "discard"; playerId: string; card: CardId }
  | { type: "useFirstAid"; playerId: string }
  | { type: "give"; playerId: string; to: string; card: CardId }
  | { type: "offerTrade"; playerId: string; to: string; give: CardId; take: CardId }
  | { type: "offerRide"; playerId: string; to: string }
  | { type: "askWalkie"; playerId: string; to: string }
  | { type: "respond"; playerId: string; accept: boolean }
  | { type: "drive"; playerId: string; to: Position }
  | { type: "park"; playerId: string }
  | { type: "endTurn"; playerId: string }
);
