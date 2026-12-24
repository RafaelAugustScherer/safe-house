export const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function toast(msg: string, kind: "error" | "info" = "error") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.setAttribute("role", kind === "error" ? "alert" : "status");
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/** Says something to screen readers only. */
export function announce(msg: string) {
  const live = document.getElementById("live");
  if (live) live.textContent = msg;
}

/** Text for screen readers next to an icon or a bare number. */
export const sr = (s: string) => `<span class="sr">${esc(s)}</span>`;

const focusKey = (el: Element | null) => {
  if (!(el instanceof HTMLElement)) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  const key = el.dataset.key;
  return key ? `[data-key="${CSS.escape(key)}"]` : null;
};

/**
 * Redraws with `draw` and puts keyboard focus back on the same control, or on `fallback`
 * when that control is gone. Without this every game update would drop the focus.
 */
export function keepFocus(root: HTMLElement, fallback: string, draw: () => void) {
  const active = root.contains(document.activeElement) ? document.activeElement : null;
  const key = focusKey(active);
  draw();
  if (!active) return;
  const again = (key && root.querySelector<HTMLElement>(key)) || root.querySelector<HTMLElement>(fallback);
  again?.focus({ preventScroll: true });
}

export const savedName = () => localStorage.getItem("safehouse:name") ?? "";
export const saveName = (n: string) => localStorage.setItem("safehouse:name", n);
