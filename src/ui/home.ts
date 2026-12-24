import type { PlayerColor } from "../engine/types";
import { createRoom, watchRoomList } from "../net/rooms";
import { esc, savedName, saveName, toast } from "./dom";
import { T } from "./i18n";
import { langMenu, wireLangMenu } from "./language";
import { swatches } from "./swatches";

export function showHome(ui: HTMLElement, uid: string) {
  let color: PlayerColor = "red";
  ui.innerHTML = `
    <div class="home">
      <main class="panel home-panel">
        <div class="langrow">${langMenu()}</div>
        <h1 class="logo">SAFE HOUSE</h1>
        <p class="tagline">${T.tagline}</p>
        <label>${T.yourName} <input id="name" maxlength="20" value="${esc(savedName())}" placeholder="${T.namePlaceholder}"/></label>
        <label>${T.roomName} <input id="room" maxlength="30" placeholder="${T.roomPlaceholder}"/></label>
        ${swatches(color)}
        <button id="create" class="primary">${T.createRoom}</button>
        <h2>${T.openRooms}</h2>
        <ul id="rooms" class="rooms"><li class="muted">${T.loading}</li></ul>
      </main>
    </div>`;
  wireLangMenu(ui);
  const name = ui.querySelector<HTMLInputElement>("#name")!;
  ui.querySelectorAll<HTMLButtonElement>(".swatch").forEach((b) =>
    b.addEventListener("click", () => {
      color = b.dataset.color as PlayerColor;
      ui.querySelectorAll(".swatch").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    }),
  );
  ui.querySelector("#create")!.addEventListener("click", async () => {
    if (!name.value.trim()) {
      name.focus();
      return toast(T.typeName);
    }
    saveName(name.value.trim());
    const roomName = ui.querySelector<HTMLInputElement>("#room")!.value.trim() || T.defaultRoom(name.value.trim());
    const id = await createRoom(uid, name.value.trim(), roomName, color);
    location.hash = `#/room/${id}`;
  });
  watchRoomList((rooms) => {
    const list = ui.querySelector("#rooms");
    if (!list) return;
    list.innerHTML = rooms.length
      ? rooms
          .map(
            (r) => `<li><a href="#/room/${r.id}"><b>${esc(r.name)}</b>
              <span>${esc(r.hostName)} · ${T.playerCount(r.players)} · ${r.status === "lobby" ? T.waiting : T.playing}</span></a></li>`,
          )
          .join("")
      : `<li class="muted">${T.noRooms}</li>`;
    list.querySelectorAll("a").forEach((a) =>
      a.addEventListener("click", () => name.value.trim() && saveName(name.value.trim())),
    );
  });
}
