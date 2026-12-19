import { PLAYER_COLORS, type PlayerColor } from "../engine/types";
import { createRoom, watchRoomList } from "../net/rooms";
import { esc, savedName, saveName, toast } from "./dom";

export function showHome(ui: HTMLElement, uid: string) {
  let color: PlayerColor = "red";
  ui.innerHTML = `
    <div class="home">
      <div class="panel home-panel">
        <h1 class="logo">SAFE HOUSE</h1>
        <p class="tagline">Reach the Safe House alive. Help the others on the way.</p>
        <label>Your name <input id="name" maxlength="20" value="${esc(savedName())}" placeholder="Survivor"/></label>
        <label>Room name <input id="room" maxlength="30" placeholder="Friday night"/></label>
        <div class="colors">${PLAYER_COLORS.map((c) => `<button class="swatch ${c}${c === color ? " on" : ""}" data-color="${c}" title="${c}"></button>`).join("")}</div>
        <button id="create" class="primary">Create room</button>
        <h3>Open rooms</h3>
        <ul id="rooms" class="rooms"><li class="muted">Loading…</li></ul>
      </div>
    </div>`;
  const name = ui.querySelector<HTMLInputElement>("#name")!;
  ui.querySelectorAll<HTMLButtonElement>(".swatch").forEach((b) =>
    b.addEventListener("click", () => {
      color = b.dataset.color as PlayerColor;
      ui.querySelectorAll(".swatch").forEach((x) => x.classList.toggle("on", x === b));
    }),
  );
  ui.querySelector("#create")!.addEventListener("click", async () => {
    if (!name.value.trim()) return toast("Type your name first.");
    saveName(name.value.trim());
    const id = await createRoom(uid, name.value.trim(), ui.querySelector<HTMLInputElement>("#room")!.value.trim(), color);
    location.hash = `#/room/${id}`;
  });
  watchRoomList((rooms) => {
    const list = ui.querySelector("#rooms");
    if (!list) return;
    list.innerHTML = rooms.length
      ? rooms
          .map(
            (r) => `<li><a href="#/room/${r.id}"><b>${esc(r.name)}</b>
              <span>${esc(r.hostName)} · ${r.players}/5 · ${r.status === "lobby" ? "waiting" : "playing"}</span></a></li>`,
          )
          .join("")
      : `<li class="muted">No open rooms. Create one!</li>`;
    list.querySelectorAll("a").forEach((a) =>
      a.addEventListener("click", () => name.value.trim() && saveName(name.value.trim())),
    );
  });
}
