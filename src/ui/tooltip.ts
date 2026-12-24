/**
 * One tooltip for the whole page. Any element with `data-tip` shows it on hover, on a tap and,
 * if it can take focus, on keyboard focus. `data-tip-focus` shows only on keyboard focus and taps,
 * for rows whose parts have their own tips. Escape hides it (WCAG 1.4.13).
 */
const DELAY_MS = 250;
const HOLD_MS = 450;
const GAP = 8;

let tip: HTMLElement;
let anchor: HTMLElement | null = null;
let timer = 0;
let pointer = { x: -1, y: -1, touch: false };

const textOf = (el: HTMLElement) => el.dataset.tip || el.dataset.tipFocus || "";
const closest = (t: EventTarget | null, selector: string) => (t instanceof Element ? t.closest<HTMLElement>(selector) : null);
const isControl = (el: HTMLElement) => el.matches("button, a");

function show(el: HTMLElement) {
  clearTimeout(timer);
  const text = textOf(el);
  if (!text) return hide();
  if (anchor !== el) anchor?.removeAttribute("aria-describedby");
  anchor = el;
  tip.textContent = text;
  tip.hidden = false;
  if (el.getAttribute("aria-label") !== text) el.setAttribute("aria-describedby", tip.id);
  const a = el.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = tip;
  const below = a.bottom + GAP + h <= window.innerHeight;
  tip.style.left = `${Math.max(GAP, Math.min(a.left + a.width / 2 - w / 2, window.innerWidth - w - GAP))}px`;
  tip.style.top = `${below ? a.bottom + GAP : Math.max(GAP, a.top - GAP - h)}px`;
}

function hide() {
  clearTimeout(timer);
  anchor?.removeAttribute("aria-describedby");
  anchor = null;
  tip.hidden = true;
}

const showSoon = (el: HTMLElement, ms: number) => {
  clearTimeout(timer);
  timer = window.setTimeout(() => el.isConnected && show(el), ms);
};

export function setupTooltips() {
  tip = document.createElement("div");
  tip.id = "tip";
  tip.className = "tip";
  tip.setAttribute("role", "tooltip");
  tip.setAttribute("aria-hidden", "true"); // read through aria-describedby, never as loose text
  tip.hidden = true;
  document.body.appendChild(tip);

  document.addEventListener("pointerover", (e) => {
    pointer = { x: e.clientX, y: e.clientY, touch: e.pointerType === "touch" };
    if (pointer.touch) return;
    const el = closest(e.target, "[data-tip]");
    if (el === anchor && el) return clearTimeout(timer);
    if (el) showSoon(el, anchor ? 0 : DELAY_MS);
    else if (closest(e.target, "#tip")) clearTimeout(timer);
    else {
      clearTimeout(timer);
      timer = window.setTimeout(hide, 120); // time to move onto the tooltip itself
    }
  });
  document.addEventListener("pointermove", (e) => (pointer = { x: e.clientX, y: e.clientY, touch: e.pointerType === "touch" }));
  document.addEventListener("pointerdown", (e) => {
    if (closest(e.target, "#tip")) return;
    hide();
    if (e.pointerType !== "touch") return;
    const el = closest(e.target, "[data-tip], [data-tip-focus]");
    // A tap explains plain text and icons; a control needs a long press, because a tap uses it
    if (!el) return;
    if (isControl(el)) showSoon(el, HOLD_MS);
    else show(el);
  });
  document.addEventListener("pointerup", () => {
    if (!anchor) clearTimeout(timer);
  });
  document.addEventListener("focusin", (e) => {
    const el = closest(e.target, "[data-tip], [data-tip-focus]");
    if (el && el === e.target && el.matches(":focus-visible")) show(el);
  });
  document.addEventListener("focusout", (e) => e.target === anchor && hide());
  document.addEventListener("keydown", (e) => e.key === "Escape" && hide());
}

/** Call after the page is redrawn: keeps the tooltip on the element that replaced its own. */
export function refreshTooltip() {
  if (!anchor || anchor.isConnected) return;
  const focused = document.activeElement as HTMLElement | null;
  const under = pointer.touch ? null : closest(document.elementFromPoint(pointer.x, pointer.y), "[data-tip]");
  if (under) show(under);
  else if (focused && textOf(focused) && focused.matches(":focus-visible")) show(focused);
  else hide();
}
