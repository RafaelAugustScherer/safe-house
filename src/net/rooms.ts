import {
  get, onValue, push, ref, runTransaction, set, query, orderByChild, limitToLast,
} from "firebase/database";
import { apply, newGame, RuleError } from "../engine/engine";
import type { Action, GameState, PlayerColor } from "../engine/types";
import { db } from "./firebase";

/**
 * Room layout in the Realtime Database:
 *   rooms/{id}/meta     { name, hostName, status, players, updatedAt }  (for the lobby list)
 *   rooms/{id}/members  { [uid]: true }                                  (used by security rules)
 *   rooms/{id}/state    the whole GameState as a JSON string
 *   rooms/{id}/version  increments on every accepted action
 *
 * There is no game server: the player who acts runs the rules engine
 * locally and commits the new state in a transaction, so two actions can
 * never overwrite each other.
 */
export interface RoomMeta {
  name: string;
  hostName: string;
  status: GameState["status"];
  players: number;
  updatedAt: number;
}

interface RoomNode {
  meta: RoomMeta;
  members: Record<string, true>;
  state: string;
  version: number;
}

function metaOf(name: string, s: GameState): RoomMeta {
  return {
    name,
    hostName: s.players[s.hostId]?.name ?? "",
    status: s.status,
    players: s.order.length,
    updatedAt: Date.now(),
  };
}

export async function createRoom(uid: string, playerName: string, roomName: string, color: PlayerColor) {
  const roomRef = push(ref(db, "rooms"));
  const state = newGame(uid, playerName, color);
  const node: RoomNode = {
    meta: metaOf(roomName || `${playerName}'s room`, state),
    members: { [uid]: true },
    state: JSON.stringify(state),
    version: 1,
  };
  await set(roomRef, node);
  return roomRef.key!;
}

export function watchRoomList(cb: (rooms: Array<RoomMeta & { id: string }>) => void) {
  const q = query(ref(db, "rooms"), orderByChild("meta/updatedAt"), limitToLast(50));
  return onValue(q, (snap) => {
    const out: Array<RoomMeta & { id: string }> = [];
    const dayAgo = Date.now() - 24 * 3600 * 1000;
    snap.forEach((child) => {
      const meta = child.child("meta").val() as RoomMeta | null;
      if (meta && meta.updatedAt > dayAgo && meta.status !== "finished") out.push({ id: child.key!, ...meta });
    });
    cb(out.reverse());
  });
}

export function watchRoom(id: string, cb: (state: GameState | null, version: number) => void) {
  return onValue(ref(db, `rooms/${id}`), (snap) => {
    const node = snap.val() as RoomNode | null;
    cb(node ? (JSON.parse(node.state) as GameState) : null, node?.version ?? 0);
  });
}

export async function roomExists(id: string) {
  return (await get(ref(db, `rooms/${id}/meta`))).exists();
}

/**
 * Applies an action through the rules engine inside a transaction.
 * Resolves with the new state, or rejects with a RuleError code.
 */
export async function sendAction(id: string, action: Action): Promise<GameState> {
  let error: unknown = null;
  let result: GameState | null = null;
  const res = await runTransaction(ref(db, `rooms/${id}`), (node: RoomNode | null) => {
    if (!node) return node; // cache not warm yet; Firebase retries with server data
    error = null;
    try {
      const next = apply(JSON.parse(node.state) as GameState, action);
      result = next;
      const members = { ...(node.members ?? {}) };
      if (action.type === "join") members[action.playerId] = true;
      return {
        meta: metaOf(node.meta.name, next),
        members,
        state: JSON.stringify(next),
        version: node.version + 1,
      };
    } catch (e) {
      error = e;
      return undefined; // abort
    }
  }, { applyLocally: false });
  if (error) throw error;
  if (!res.committed || !result) throw new RuleError("notCommitted");
  return result;
}
