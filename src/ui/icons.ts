import {
  ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, Biohazard, BriefcaseMedical, CarFront, Check, ChevronDown, Crown, Dices, Footprints, Gift,
  Globe, HeartHandshake, House, Layers, Link, Map as MapIcon, MapPin, PackageOpen, Radio, ScrollText, Skull, Tent, Trophy, X,
} from "lucide";

const ICONS = {
  left: ArrowLeft, right: ArrowRight, up: ArrowUp, trade: ArrowLeftRight, infected: Biohazard, firstAid: BriefcaseMedical, ride: CarFront,
  check: Check, down: ChevronDown, host: Crown, dice: Dices, walk: Footprints, give: Gift, language: Globe, help: HeartHandshake,
  safe: House, cards: Layers, link: Link, map: MapIcon, place: MapPin, box: PackageOpen, walkie: Radio, log: ScrollText,
  dead: Skull, tent: Tent, winner: Trophy, close: X,
};
export type IconName = keyof typeof ICONS;

/** An inline icon. Always decorative: the text, label or tooltip next to it carries the meaning. */
export const icon = (name: IconName) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]
    .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(" ")}/>`)
    .join("")}</svg>`;

/** Pips of each die face, as positions on a 3 x 3 grid. */
const PIPS = [[], [4], [2, 6], [2, 4, 6], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

/** A die face; the caller says the number in text. */
export const dieFace = (n: number) =>
  `<svg class="die" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="29" height="29" rx="6"/>${(PIPS[n] ?? [])
    .map((i) => `<circle cx="${8 + (i % 3) * 8}" cy="${8 + Math.floor(i / 3) * 8}" r="2.7"/>`)
    .join("")}</svg>`;
