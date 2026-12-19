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
