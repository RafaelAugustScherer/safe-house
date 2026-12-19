import { PLAYER_COLORS, type PlayerColor } from "../engine/types";
import { createRoom, watchRoomList } from "../net/rooms";
import { esc, savedName, saveName, toast } from "./dom";
import { T, langSwitch, wireLangSwitch } from "./i18n";

export function showHome(ui: HTMLElement, uid: string) {
  let color: PlayerColor = "red";
  ui.innerHTML = `
    <div class="home">
      <div class="panel home-panel">
        <div class="langrow">${langSwitch()}</div>
        <h1 class="logo">SAFE HOUSE</h1>
        <p class="tagline">${T.tagline}</p>
        <label>${T.yourName} <input id="name" maxlength="20" value="${esc(savedName())}" placeholder="${T.namePlaceholder}"/></label>
        <label>${T.roomName} <input id="room" maxlength="30" placeholder="${T.roomPlaceholder}"/></label>
        <div class="colors">${PLAYER_COLORS.map((c) => `<button class="swatch ${c}${c === color ? " on" : ""}" data-color="${c}" title="${c}"></button>`).join("")}</div>
        <button id="create" class="primary">${T.createRoom}</button>
        <h3>${T.openRooms}</h3>
        <ul id="rooms" class="rooms"><li class="muted">${T.loading}</li></ul>
      </div>
    </div>`;
  wireLangSwitch(ui);
  const name = ui.querySelector<HTMLInputElement>("#name")!;
  ui.querySelectorAll<HTMLButtonElement>(".swatch").forEach((b) =>
    b.addEventListener("click", () => {
      color = b.dataset.color as PlayerColor;
      ui.querySelectorAll(".swatch").forEach((x) => x.classList.toggle("on", x === b));
    }),
  );
  ui.querySelector("#create")!.addEventListener("click", async () => {
    if (!name.value.trim()) return toast(T.typeName);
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
              <span>${esc(r.hostName)} · ${r.players}/5 · ${r.status === "lobby" ? T.waiting : T.playing}</span></a></li>`,
          )
          .join("")
      : `<li class="muted">${T.noRooms}</li>`;
    list.querySelectorAll("a").forEach((a) =>
      a.addEventListener("click", () => name.value.trim() && saveName(name.value.trim())),
    );
  });
}
