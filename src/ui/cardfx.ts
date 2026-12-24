const FLIP_MS = 650;
const STAGGER_MS = 120;

/** Card id → time it entered the hand (ms). Null until the first render of a room. */
let seen: Map<string, number> | null = null;

/**
 * Flips in cards that are new to this player's hand. Call after every render
 * of the hand: the hand is redrawn on each game update, so a flip still running
 * resumes where it was instead of restarting or being cut off. The first call
 * only records the hand, so reopening a room does not replay every card.
 */
export function flipNewCards(root: HTMLElement) {
  const cards = [...root.querySelectorAll<HTMLElement>(".hand .card[data-card]")];
  const now = performance.now();
  const first = !seen;
  const prev: Map<string, number> = seen ?? new Map();
  const next = new Map<string, number>();
  let stagger = 0;
  for (const c of cards) {
    const id = c.dataset.card!;
    let start = prev.get(id);
    if (start === undefined) {
      start = first ? -Infinity : now + stagger;
      if (!first) stagger += STAGGER_MS;
    }
    next.set(id, start);
    const elapsed = now - start;
    if (elapsed < FLIP_MS) {
      c.style.animationDelay = `${-elapsed}ms`;
      c.classList.add("drawn");
    }
  }
  seen = next;
}

/** Forget the hand, e.g. when opening another room. */
export function resetCardFx() {
  seen = null;
}

/** Hand card sizes, as in Dream Card Game: small at rest, about 2.5x on hover. */
export const HAND = { width: 92, phoneWidth: 64, minWidth: 58, ratio: 7 / 5, gap: 8, zoom: 2.5, zoomedMinWidth: 200, margin: 8 };

/**
 * Sizes the hand cards to fit their row and sets how far each enlarged card
 * slides sideways so it stays fully on screen. Call after every render and on resize.
 */
export function layoutHand(root: HTMLElement) {
  const row = root.querySelector<HTMLElement>(".hand .cards");
  if (!row) return;
  const cards = [...row.querySelectorAll<HTMLElement>(".card")];
  if (!cards.length) return;
  const avail = row.clientWidth || window.innerWidth;
  const width = Math.max(HAND.minWidth, Math.min(window.innerWidth <= 800 || window.innerHeight <= 500 ? HAND.phoneWidth : HAND.width, Math.floor((avail - HAND.gap * (cards.length - 1)) / cards.length)));
  const zoom = Math.max(HAND.zoom, Math.min(HAND.zoomedMinWidth, window.innerWidth - 2 * HAND.margin) / width);
  row.style.setProperty("--w", `${width}px`);
  row.style.setProperty("--h", `${Math.round(width * HAND.ratio)}px`);
  row.style.setProperty("--zoom", String(zoom));
  const big = width * zoom;
  for (const c of cards) {
    const x = c.getBoundingClientRect().left;
    const left = Math.min(Math.max(x + width / 2 - big / 2, HAND.margin), Math.max(HAND.margin, window.innerWidth - big - HAND.margin));
    c.style.setProperty("--shift", `${Math.round(left - x)}px`);
  }
}

window.addEventListener("resize", () => layoutHand(document.body));
