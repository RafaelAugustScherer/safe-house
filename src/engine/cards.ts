export type CardKind = "item" | "weapon" | "vehicle";

export interface ItemDef {
  kind: "item";
  key: "firstAid" | "crowbar" | "walkie" | "backpack" | "map";
  copies: number;
  oneUse: boolean;
}

export interface WeaponDef {
  kind: "weapon";
  key: string;
  copies: number;
  firearm: boolean;
  /** Makes a sound penalty when used (all firearms and the Chainsaw). */
  loud: boolean;
  /** Kill a zombie if at least one of two dice is <= this. */
  zombie: number;
  /** Kill the horde if at least one of two dice is <= this (0 = no chance). */
  horde: number;
}

export interface VehicleDef {
  kind: "vehicle";
  key: string;
  copies: number;
  spaces: number;
  /** Pass a zombie safely if at least one of two dice is <= this. */
  pass: number;
  seats: number;
  motorized: boolean;
}

export type CardDef = ItemDef | WeaponDef | VehicleDef;

// 40 cards: 13 items, 22 weapons (2 of each), 5 vehicles (1 of each).
export const CARD_DEFS: CardDef[] = [
  { kind: "item", key: "firstAid", copies: 4, oneUse: true },
  { kind: "item", key: "map", copies: 3, oneUse: true },
  { kind: "item", key: "crowbar", copies: 2, oneUse: false },
  { kind: "item", key: "walkie", copies: 2, oneUse: false },
  { kind: "item", key: "backpack", copies: 2, oneUse: false },

  { kind: "weapon", key: "glock", copies: 2, firearm: true, loud: true, zombie: 2, horde: 0 },
  { kind: "weapon", key: "ak47", copies: 2, firearm: true, loud: true, zombie: 4, horde: 2 },
  { kind: "weapon", key: "m1", copies: 2, firearm: true, loud: true, zombie: 5, horde: 3 },
  { kind: "weapon", key: "shotgun", copies: 2, firearm: true, loud: true, zombie: 3, horde: 1 },
  { kind: "weapon", key: "chainsaw", copies: 2, firearm: false, loud: true, zombie: 2, horde: 0 },
  { kind: "weapon", key: "survivalKnife", copies: 2, firearm: false, loud: false, zombie: 2, horde: 0 },
  { kind: "weapon", key: "shovel", copies: 2, firearm: false, loud: false, zombie: 2, horde: 0 },
  { kind: "weapon", key: "bat", copies: 2, firearm: false, loud: false, zombie: 2, horde: 0 },
  { kind: "weapon", key: "kitchenKnife", copies: 2, firearm: false, loud: false, zombie: 2, horde: 0 },
  { kind: "weapon", key: "axe", copies: 2, firearm: false, loud: false, zombie: 3, horde: 0 },
  { kind: "weapon", key: "machete", copies: 2, firearm: false, loud: false, zombie: 2, horde: 0 },

  { kind: "vehicle", key: "motorcycle", copies: 1, spaces: 4, pass: 2, seats: 1, motorized: true },
  { kind: "vehicle", key: "bicycle", copies: 1, spaces: 5, pass: 2, seats: 0, motorized: false },
  { kind: "vehicle", key: "buggy", copies: 1, spaces: 5, pass: 3, seats: 1, motorized: true },
  { kind: "vehicle", key: "tractor", copies: 1, spaces: 3, pass: 5, seats: 0, motorized: true },
  { kind: "vehicle", key: "pickup", copies: 1, spaces: 4, pass: 4, seats: 2, motorized: true },
];

/** Card ids look like "glock#1". */
export type CardId = string;

export function cardKey(id: CardId): string {
  return id.split("#")[0];
}

const BY_KEY = new Map(CARD_DEFS.map((d) => [d.key, d]));

export function def(id: CardId): CardDef {
  const d = BY_KEY.get(cardKey(id));
  if (!d) throw new Error(`Unknown card ${id}`);
  return d;
}

export function weapon(id: CardId): WeaponDef {
  const d = def(id);
  if (d.kind !== "weapon") throw new Error(`${id} is not a weapon`);
  return d;
}

export function vehicle(id: CardId): VehicleDef {
  const d = def(id);
  if (d.kind !== "vehicle") throw new Error(`${id} is not a vehicle`);
  return d;
}

export function allCards(kind: CardKind): CardId[] {
  const ids: CardId[] = [];
  for (const d of CARD_DEFS)
    if (d.kind === kind) for (let i = 1; i <= d.copies; i++) ids.push(`${d.key}#${i}`);
  return ids;
}
