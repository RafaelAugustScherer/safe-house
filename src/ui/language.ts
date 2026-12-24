import { icon } from "./icons";
import { LANGS, T, lang, setLang, type Lang } from "./i18n";

let open = false;

/** The language list: a button with the current language that opens every language, the current one ticked. */
export const langMenu = () => `
  <div class="lang">
    <button class="ghost" id="lang" aria-haspopup="menu" aria-expanded="${open}" aria-controls="langlist" aria-label="${T.language}: ${LANGS[lang]}" data-tip="${T.language}">
      ${icon("language")}<span class="wide">${LANGS[lang]}</span>${icon("down")}</button>
    <ul id="langlist" role="menu" aria-label="${T.language}" ${open ? "" : "hidden"}>${(Object.keys(LANGS) as Lang[])
      .map(
        (l) => `<li role="none"><button role="menuitemradio" aria-checked="${l === lang}" tabindex="-1" id="lang-${l}" lang="${l === "pt" ? "pt-BR" : l}" data-lang="${l}">
          ${icon("check")}<span>${LANGS[l]}</span></button></li>`,
      )
      .join("")}</ul>
  </div>`;

export function wireLangMenu(root: HTMLElement) {
  const box = root.querySelector<HTMLElement>(".lang")!;
  const button = box.querySelector<HTMLButtonElement>("#lang")!;
  const list = box.querySelector<HTMLElement>("#langlist")!;
  const options = [...list.querySelectorAll<HTMLButtonElement>("[data-lang]")];

  const toggle = (to: boolean) => {
    open = to;
    list.hidden = !to;
    button.setAttribute("aria-expanded", String(to));
    if (to) options.find((o) => o.dataset.lang === lang)?.focus();
  };
  button.addEventListener("click", () => toggle(!open));
  button.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown") return;
    e.preventDefault();
    toggle(true);
  });
  options.forEach((o) =>
    o.addEventListener("click", () => {
      const l = o.dataset.lang as Lang;
      if (l !== lang) return setLang(l);
      toggle(false);
      button.focus();
    }),
  );
  list.addEventListener("keydown", (e) => {
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      options[(to + options.length) % options.length].focus();
    } else if (e.key === "Escape") {
      e.stopPropagation(); // closes the list only, not a throw in progress
      toggle(false);
      button.focus();
    } else if (e.key === "Tab") toggle(false);
  });
}

document.addEventListener("pointerdown", (e) => {
  if (!open || (e.target as Element).closest?.(".lang")) return;
  open = false;
  document.getElementById("langlist")?.setAttribute("hidden", "");
  document.getElementById("lang")?.setAttribute("aria-expanded", "false");
});
