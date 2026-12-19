// All player-facing text lives here so a second language can be added later.
import type { LogEntry } from "../engine/types";

export const CARD_TEXT: Record<string, { name: string; text: string }> = {
  firstAid: { name: "First Aid", text: "Cures an infection caused by a zombie. One use." },
  crowbar: { name: "Crowbar", text: "Open boxes without making noise." },
  walkie: { name: "Walkie-talkie", text: "If another survivor ahead of you has one, they can pull you up to their position (they earn a help point). Works from the Safe House too." },
  backpack: { name: "Backpack", text: "You can carry two weapons." },
  map: { name: "Map", text: "Hide from one zombie attack. Does not work on the horde. One use." },
  glock: { name: "Glock-18", text: "Firearm. Zombie: 1-2 on either die. Horde: no chance." },
  ak47: { name: "AK-47", text: "Firearm. Zombie: 1-4 on either die. Horde: 1-2." },
  m1: { name: "M1 Rifle", text: "Firearm. Zombie: 1-5 on either die. Horde: 1-3." },
  shotgun: { name: "Shotgun", text: "Firearm. Zombie: 1-3 on either die. Horde: 1." },
  chainsaw: { name: "Chainsaw", text: "Melee, loud. Zombie: 1-2 on either die. Horde: no chance." },
  survivalKnife: { name: "Survival Knife", text: "Melee. Zombie: 1-2 on either die. Horde: no chance." },
  shovel: { name: "Shovel", text: "Melee. Zombie: 1-2 on either die. Horde: no chance." },
  bat: { name: "Baseball Bat", text: "Melee. Zombie: 1-2 on either die. Horde: no chance." },
  kitchenKnife: { name: "Kitchen Knife", text: "Melee. Zombie: 1-2 on either die. Horde: no chance." },
  axe: { name: "Axe", text: "Melee. Zombie: 1-3 on either die. Horde: no chance." },
  machete: { name: "Machete", text: "Melee. Zombie: 1-2 on either die. Horde: no chance." },
  motorcycle: { name: "Motorcycle", text: "Up to 4 spaces now. Pass a zombie on 1-2. Carries 1 passenger. Loud." },
  bicycle: { name: "Bicycle", text: "Up to 5 spaces now. Pass a zombie on 1-2. Silent." },
  buggy: { name: "Buggy", text: "Up to 5 spaces now. Pass a zombie on 1-3. Carries 1 passenger. Loud." },
  tractor: { name: "Tractor", text: "Up to 3 spaces now. Pass a zombie on 1-5. Loud." },
  pickup: { name: "Pickup", text: "Up to 4 spaces now. Pass a zombie on 1-4. Carries 2 passengers. Loud." },
};

export const cardName = (id: string) => CARD_TEXT[id.split("#")[0]]?.name ?? id;

export const ERRORS: Record<string, string> = {
  notYourTurn: "It's not your turn.",
  wrongPhase: "You can't do that right now.",
  columnTaken: "That column is taken.",
  illegalStep: "You can't move there.",
  illegalDrive: "You can't drive there.",
  tooFar: "You must be within one space of that survivor.",
  theirHandsFull: "Their hands are full.",
  handsFull: "That trade would go over a carry limit.",
  roomFull: "This room is full.",
  alreadyStarted: "This game has already started.",
  colorTaken: "That colour is taken.",
  notCommitted: "Someone else acted first, try again.",
};

type Names = (id: string) => string;

export function describe(e: LogEntry, name: Names): string {
  const p = e.params;
  const who = p.player ? name(String(p.player)) : "";
  switch (e.key) {
    case "started": return "The game has started. Roll for turn order.";
    case "initRoll": return `${who} rolled ${p.value} for turn order.`;
    case "initTie": return "Tie! The tied survivors roll again.";
    case "draw": return `${who} got ${cardName(String(p.card))}.`;
    case "deckEmpty": return `${who} found nothing: the ${p.kind} pack is empty.`;
    case "doubles": return `${who} rolled double ${p.value} and rolls again.`;
    case "rolled": return `${who} rolled ${p.a} and ${p.b}: ${p.steps} space${p.steps === 1 ? "" : "s"}.`;
    case "zombieKilled": return `${who} killed a zombie with the ${cardName(String(p.card))}.`;
    case "meleeMiss": return `${who} missed with the ${cardName(String(p.card))} and was devoured.`;
    case "zombieKillsUnarmed": return `${who} had no weapon and was devoured by a zombie.`;
    case "hordeKillsUnarmed": return `${who} had no weapon and was torn apart by the horde.`;
    case "hordeKilled": return `${who} wiped out a Zombie Horde with the ${cardName(String(p.card))}!`;
    case "hordeWins": return `${who} could not stop the horde.`;
    case "infected": return `${who} is infected! Use First Aid within 2 rounds.`;
    case "infectionWarning": return `${who} feels the infection spreading: last turn to heal.`;
    case "infectionDeath": return `${who} died of the infection.`;
    case "healed": return `${who} used First Aid and is cured.`;
    case "respawn": return `${who} died and starts again from the start line.`;
    case "dead": return `${who} died. Someone already reached the Safe House, so there is no restart.`;
    case "safe": return `${who} reached the Safe House! (#${p.order})`;
    case "sound": return `${who} made noise. The horde moves closer…`;
    case "hordeMoves": return `The horde moves from ${p.from} to ${p.to}.`;
    case "hid": return `${who} used the Map and hid from the zombie.`;
    case "weaponWornOut": return `${who}'s ${cardName(String(p.card))} is worn out.`;
    case "openBox": return `${who} opened a box (rolled ${p.value}).`;
    case "searchTent": return `${who} searched a tent (rolled ${p.value}${p.value === 3 ? ": a zombie!" : ""}).`;
    case "discard": return `${who} dropped the ${cardName(String(p.card))}.`;
    case "gave": return `${who} gave the ${cardName(String(p.card))} to ${name(String(p.to))} (+1 help point).`;
    case "accepted": return `${who} accepted the ${p.type}.`;
    case "declined": return `${who} declined the ${p.type}.`;
    case "passedZombie": return `${who} drove past a zombie unharmed.`;
    case "park": return `${who} left the ${cardName(String(p.card))} behind.`;
    case "left": return `${who} left the game.`;
    case "gameOver": return p.winner ? `Game over! ${name(String(p.winner))} wins.` : "Game over! Nobody made it.";
    default: return e.key;
  }
}
