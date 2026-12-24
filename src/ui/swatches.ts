import { PLAYER_COLORS, type PlayerColor } from "../engine/types";
import { T } from "./i18n";
import { icon } from "./icons";

/** The colour picker. The chosen colour has a tick, so it does not rely on colour alone. */
export const swatches = (mine: PlayerColor, taken: PlayerColor[] = []) => `
  <div class="colors" role="group" aria-label="${T.colour}">
    <span class="fieldname" aria-hidden="true">${T.colour}</span>
    ${PLAYER_COLORS.map((c) => {
      const gone = c !== mine && taken.includes(c);
      const label = gone ? T.colourTaken(T.colours[c]) : T.colours[c];
      return `<button class="swatch ${c}" data-act="color" data-key="color-${c}" data-color="${c}" aria-pressed="${c === mine}" aria-disabled="${gone}" aria-label="${label}" data-tip="${label}">${icon(gone ? "close" : "check")}</button>`;
    }).join("")}
  </div>`;
