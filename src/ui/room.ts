import { BOXES, COLUMNS, SAFE, cell, type Position } from "../engine/board";
import { def, weapon, vehicle as vehicleDef, type CardId } from "../engine/cards";
import {
  ITEM_LIMIT, RuleError, hasItem, legalDrives, legalSteps, playersNear, rideCandidates, walkieTargets, weaponLimit,
} from "../engine/engine";
import { PLAYER_COLORS, type Action, type GameState, type Player, type PlayerColor } from "../engine/types";
import { sendAction, watchRoom } from "../net/rooms";
import { BoardScene } from "../render/scene";
import { CARD_TEXT, ERRORS, cardName, describe } from "./i18n";
import { esc, savedName, saveName, toast } from "./dom";

type Distributive<T> = T extends unknown ? Omit<T, "playerId"> : never;

export function showRoom(ui: HTMLElement, uid: string, roomId: string) {
  const scene = new BoardScene(document.getElementById("scene")!);
  let state: GameState | null = null;
  let busy = false;
  let lastRollShown = 0;
  let selected: CardId | null = null;
  let tradeFor: { to: string; give: CardId } | null = null;
  const name = (id: string) => state?.players[id]?.name ?? "?";

  async function act(a: Distributive<Action>) {
    if (busy) return;
    busy = true;
    try {
      await sendAction(roomId, { ...a, playerId: uid } as Action);
    } catch (e) {
      const code = e instanceof RuleError ? e.message : String(e);
      toast(ERRORS[code] ?? code);
    } finally {
      busy = false;
    }
  }

  scene.onCellClick = (pos: Position) => {
    if (!state) return;
    const phase = state.turn.phase;
    if (phase === "chooseColumn") act({ type: "chooseColumn", column: COLUMNS.indexOf(pos[0] as never) });
    else if (phase === "move") act({ type: "step", to: pos });
    else if (phase === "vehicle") act({ type: "drive", to: pos });
  };

  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__clickCell = (pos: Position) => scene.onCellClick(pos);

  watchRoom(roomId, (s) => {
    if (!s) {
      ui.innerHTML = `<div class="panel center"><h2>Room not found</h2><a href="#/">Back</a></div>`;
      return;
    }
    state = s;
    if (!s.players[uid] && s.status === "lobby") {
      return renderJoin(s);
    }
    scene.update(s);
    updateHighlights(s);
    render(s);
    showDice(s);
  });

  function updateHighlights(s: GameState) {
    const mine = s.turn.playerId === uid;
    if (!mine) return scene.setHighlights([], "move");
    if (s.turn.phase === "chooseColumn") {
      const taken = s.order.map((id) => s.players[id].column);
      scene.setHighlights(COLUMNS.map((_, i) => i).filter((i) => !taken.includes(i)).map((i) => cell(i, 0)), "column");
    } else if (s.turn.phase === "move") scene.setHighlights(legalSteps(s, uid), "move");
    else if (s.turn.phase === "vehicle") scene.setHighlights(legalDrives(s, uid), "drive");
    else scene.setHighlights([], "move");
  }

  function renderJoin(s: GameState) {
    const taken = s.order.map((id) => s.players[id].color);
    const free = PLAYER_COLORS.filter((c) => !taken.includes(c));
    ui.innerHTML = `
      <div class="panel center">
        <h2>Join ${esc(s.players[s.hostId]?.name ?? "")}'s room</h2>
        <label>Your name <input id="name" maxlength="20" value="${esc(savedName())}"/></label>
        <button id="join" class="primary" ${free.length ? "" : "disabled"}>${free.length ? "Join" : "Room full"}</button>
        <a href="#/">Back</a>
      </div>`;
    ui.querySelector("#join")!.addEventListener("click", () => {
      const n = ui.querySelector<HTMLInputElement>("#name")!.value.trim();
      if (!n) return toast("Type your name first.");
      saveName(n);
      act({ type: "join", name: n, color: free[0] } as Distributive<Action>);
    });
  }

  // ------------------------------------------------------------ rendering

  function render(s: GameState) {
    const me = s.players[uid];
    ui.innerHTML = `
      <div class="hud">
        <header class="topbar">
          <a href="#/" class="back" title="Leave">←</a>
          <span class="title">SAFE HOUSE</span>
          <span>${s.status === "lobby" ? "Waiting for players" : s.status === "setup" ? "Setting up" : s.status === "finished" ? "Game over" : `Round ${s.round}`}</span>
          <button class="ghost" id="copy">Copy invite link</button>
        </header>
        <aside class="players">${s.order.map((id) => playerRow(s, s.players[id])).join("")}</aside>
        <aside class="log">${s.log.slice(-40).map((e) => `<p>${esc(describe(e, name))}</p>`).reverse().join("")}</aside>
        <section class="actions">${s.status === "lobby" ? lobby(s) : actions(s, me)}</section>
        ${me && s.status !== "lobby" ? `<section class="hand">${hand(s, me)}</section>` : ""}
        <div id="dice" class="dice"></div>
      </div>`;
    wire(s);
  }

  function playerRow(s: GameState, p: Player) {
    const turn = s.turn.playerId === p.id && s.status !== "lobby" && s.status !== "finished";
    const where = p.status === "dead" ? "dead" : p.pos === SAFE ? "SAFE" : (p.pos ?? "–");
    return `<div class="prow ${turn ? "turn" : ""} ${p.status}">
      <span class="dot ${p.color}"></span>
      <b>${esc(p.name)}${p.id === uid ? " (you)" : ""}${p.id === s.hostId ? " ★" : ""}</b>
      <span class="meta">${where} · ❤ ${p.helpPoints} HP${p.infected ? ` · <span class="inf">infected (${p.infected})</span>` : ""}</span>
      <span class="meta">🃏 ${p.items.length + p.weapons.length}${s.winnerId === p.id ? " · 🏆" : ""}</span>
    </div>`;
  }

  function lobby(s: GameState) {
    const me = s.players[uid];
    const taken = s.order.map((id) => s.players[id].color);
    return `<h3>Lobby (${s.order.length}/5)</h3>
      <p>Share the invite link with your friends. The host starts the game.</p>
      ${me ? `<div class="colors">${PLAYER_COLORS.map((c) => `<button class="swatch ${c}${me.color === c ? " on" : ""}" data-act="color" data-color="${c}" ${taken.includes(c) && me.color !== c ? "disabled" : ""}></button>`).join("")}</div>` : ""}
      ${s.hostId === uid ? `<button class="primary" data-act="start">Start game</button>` : `<p class="muted">Waiting for the host to start…</p>`}
      <button class="ghost" data-act="leave">Leave room</button>`;
  }

  function actions(s: GameState, me: Player | undefined): string {
    if (s.status === "finished") {
      return `<h3>${s.winnerId ? `${esc(name(s.winnerId))} wins!` : "Nobody made it."}</h3>
        <ol>${s.order
          .map((id) => s.players[id])
          .filter((p) => p.status === "safe")
          .sort((a, b) => b.helpPoints - a.helpPoints || a.safeOrder - b.safeOrder)
          .map((p) => `<li>${esc(p.name)}: ${p.helpPoints} help points (arrived #${p.safeOrder})</li>`)
          .join("")}</ol>
        <a class="primary button" href="#/">Back to rooms</a>`;
    }
    const t = s.turn;
    if (!me) return `<p class="muted">You are watching this game.</p>`;
    if (t.phase === "offer" && t.offer) {
      const o = t.offer;
      if (o.to === uid) {
        const what =
          o.type === "ride" ? `${esc(name(o.from))} offers you a ride.`
          : o.type === "walkie" ? `${esc(name(o.from))} asks you on the walkie-talkie to pull them to your position. You earn 1 help point.`
          : `${esc(name(o.from))} offers their ${cardName(o.give)} for your ${cardName(o.take)}.`;
        return `<h3>${what}</h3><button class="primary" data-act="accept">Accept</button><button data-act="decline">Decline</button>`;
      }
      return `<p class="muted">Waiting for ${esc(name(o.to))} to answer…</p>`;
    }
    if (t.phase === "initRoll") {
      return t.pending[0] === uid
        ? `<h3>Roll for turn order</h3><button class="primary" data-act="initRoll">🎲 Roll</button>`
        : `<p class="muted">Waiting for ${esc(name(t.pending[0]))} to roll…</p>`;
    }
    if (t.playerId !== uid) return `<p class="muted">${esc(name(t.playerId))}'s turn…</p>`;

    const common = commonActions(s, me);
    switch (t.phase) {
      case "chooseColumn":
        return `<h3>Choose your starting column</h3><p>Click a highlighted space on the start line.</p>`;
      case "roll":
        return `<h3>Your turn</h3><button class="primary" data-act="roll">🎲 Roll to move</button>${common}`;
      case "move":
        return `<h3>${t.stepsLeft} space${t.stepsLeft === 1 ? "" : "s"} left</h3><p>Click a highlighted space. You can move forward or sideways.</p>${firstAid(me)}`;
      case "combat": {
        const th = t.threats[0];
        const horde = th.kind === "horde";
        const opts = me.weapons
          .map((w) => {
            const d = weapon(w);
            const need = horde ? d.horde : d.zombie;
            const odds = need ? Math.round((1 - ((6 - need) / 6) ** 2) * 100) : 0;
            return `<button class="${odds ? "primary" : "danger"}" data-act="fight" data-card="${w}">${cardName(w)} · ${need ? `1-${need} (${odds}%)` : "no chance"}</button>`;
          })
          .join("");
        return `<h3>${horde ? "The Zombie Horde attacks!" : th.kind === "tentZombie" ? "A zombie was hiding in the tent!" : "A zombie attacks!"}</h3>
          <p>${horde ? "Kill it or die." : "Roll two dice; one die in range kills it. Missing with a melee weapon is death, with a firearm you kill it but get infected."}</p>
          ${opts}${!horde && hasItem(me, "map") ? `<button data-act="map">🗺 Hide with the Map</button>` : ""}${firstAid(me)}`;
      }
      case "loot": {
        const box = BOXES.includes(me.pos as string) && !s.openedBoxes.includes(me.pos as string);
        return box
          ? `<h3>A supply box</h3><p>1-3 item, 4-6 weapon.${hasItem(me, "crowbar") ? " Your crowbar keeps it quiet." : " Without a crowbar it makes noise!"}</p><button class="primary" data-act="loot">📦 Open the box</button>`
          : `<h3>A tent</h3><p>1-2 item, 3 zombie, 4-5 weapon, 6 vehicle.</p><button class="primary" data-act="loot">⛺ Search the tent</button>`;
      }
      case "vehicle": {
        const v = t.vehicle!;
        const vd = vehicleDef(v.card);
        const riders = rideCandidates(s, uid)
          .map((p) => `<button data-act="ride" data-to="${p.id}">Offer a ride to ${esc(p.name)}</button>`)
          .join("");
        return `<h3>${cardName(v.card)}: ${v.stepsLeft} space${v.stepsLeft === 1 ? "" : "s"} left</h3>
          <p>Click a highlighted space. Driving through a zombie needs 1-${vd.pass} on a die or you get infected.</p>
          ${v.passengers.length ? `<p>Passengers: ${v.passengers.map((id) => esc(name(id))).join(", ")}</p>` : ""}
          ${riders}<button data-act="park">Stop here</button>`;
      }
      case "discard":
        return `<h3>Too much to carry</h3><p>You can carry ${ITEM_LIMIT} items and ${weaponLimit(me)} weapon${weaponLimit(me) > 1 ? "s" : ""}. Click a card in your hand to drop it.</p>`;
      case "actions":
        return `<h3>End of your move</h3>${common}<button class="primary" data-act="end">End turn</button>`;
      default:
        return "";
    }
  }

  function firstAid(me: Player) {
    return me.infected && hasItem(me, "firstAid") ? `<button data-act="heal">🩹 Use First Aid</button>` : "";
  }

  function commonActions(s: GameState, me: Player) {
    const near = playersNear(s, uid);
    const walkie = walkieTargets(s, uid)
      .map((p) => `<button data-act="walkie" data-to="${p.id}">📻 Ask ${esc(p.name)} to pull you up</button>`)
      .join("");
    let give = "";
    if (selected && near.length) {
      give = near
        .map(
          (p) => `<button data-act="give" data-to="${p.id}">Give ${cardName(selected!)} to ${esc(p.name)} (+1 HP)</button>
                  <button data-act="trade" data-to="${p.id}">Trade it with ${esc(p.name)}…</button>`,
        )
        .join("");
    } else if (near.length) give = `<p class="muted">Select a card in your hand to give or trade it to ${near.map((p) => esc(p.name)).join(", ")}.</p>`;
    let trade = "";
    if (tradeFor) {
      const other = s.players[tradeFor.to];
      trade = `<div class="tradebox"><p>Pick ${esc(other.name)}'s card to ask for:</p>${[...other.items, ...other.weapons]
        .map((c) => `<button data-act="tradeFor" data-card="${c}">${cardName(c)}</button>`)
        .join("") || "<p class='muted'>They have no cards.</p>"}</div>`;
    }
    return firstAid(me) + walkie + give + trade;
  }

  function hand(s: GameState, me: Player) {
    const cards = [...me.items, ...me.weapons];
    const discarding = s.turn.phase === "discard" && s.turn.playerId === uid;
    return `<div class="handlabel">Items ${me.items.length}/${ITEM_LIMIT} · Weapons ${me.weapons.length}/${weaponLimit(me)}${discarding ? " · <b>click a card to drop it</b>" : ""}</div>
      <div class="cards">${cards.map((c) => cardHtml(c, me, discarding)).join("") || `<p class="muted">No cards.</p>`}</div>`;
  }

  function cardHtml(id: CardId, me: Player, discarding: boolean) {
    const d = def(id);
    const key = id.split("#")[0];
    const uses = d.kind === "weapon" ? `<span class="uses">${2 - (me.weaponUses[id] ?? 0)} use${2 - (me.weaponUses[id] ?? 0) === 1 ? "" : "s"} left</span>` : "";
    return `<button class="card ${d.kind} ${selected === id ? "sel" : ""} ${discarding ? "discard" : ""}" data-act="card" data-card="${id}" title="${esc(CARD_TEXT[key]?.text ?? "")}">
      <span class="art" style="background-image:url('${import.meta.env.BASE_URL}assets/cards/${key}.png')"></span>
      <span class="cname">${cardName(id)}</span>
      <span class="ctext">${esc(CARD_TEXT[key]?.text ?? "")}</span>${uses}
    </button>`;
  }

  function wire(s: GameState) {
    ui.querySelector("#copy")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(location.href);
      toast("Invite link copied.");
    });
    ui.querySelectorAll<HTMLElement>("[data-act]").forEach((el) =>
      el.addEventListener("click", () => {
        const { act: kind, card, to, color } = el.dataset;
        switch (kind) {
          case "color": return act({ type: "setColor", color: color as PlayerColor });
          case "start": return act({ type: "start" });
          case "leave":
            act({ type: "leave" }).then(() => (location.hash = "#/"));
            return;
          case "initRoll": return act({ type: "initRoll" });
          case "roll": return act({ type: "roll" });
          case "fight": return act({ type: "fight", weapon: card! });
          case "map": return act({ type: "useMap" });
          case "heal": return act({ type: "useFirstAid" });
          case "loot": return act({ type: "loot" });
          case "ride": return act({ type: "offerRide", to: to! });
          case "park": return act({ type: "park" });
          case "end":
            selected = null;
            return act({ type: "endTurn" });
          case "accept": return act({ type: "respond", accept: true });
          case "decline": return act({ type: "respond", accept: false });
          case "walkie": return act({ type: "askWalkie", to: to! });
          case "give":
            if (selected) act({ type: "give", to: to!, card: selected });
            selected = null;
            return;
          case "trade":
            if (selected) tradeFor = { to: to!, give: selected };
            return render(s);
          case "tradeFor":
            if (tradeFor) act({ type: "offerTrade", to: tradeFor.to, give: tradeFor.give, take: card! });
            tradeFor = null;
            selected = null;
            return;
          case "card":
            if (s.turn.phase === "discard" && s.turn.playerId === uid) return act({ type: "discard", card: card! });
            selected = selected === card ? null : card!;
            tradeFor = null;
            return render(s);
        }
      }),
    );
  }

  function showDice(s: GameState) {
    const r = s.lastRoll;
    const box = ui.querySelector<HTMLElement>("#dice");
    if (!r || !box) return;
    const faces = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
    const label = `${esc(name(r.playerId))} · ${r.purpose}`;
    if (r.n === lastRollShown) {
      box.innerHTML = `<div class="dlabel">${label}</div>${r.dice.map((d) => `<span>${faces[d]}</span>`).join("")}`;
      return;
    }
    lastRollShown = r.n;
    let ticks = 0;
    const timer = setInterval(() => {
      const el = ui.querySelector<HTMLElement>("#dice");
      if (!el) return clearInterval(timer);
      const done = ++ticks > 8;
      el.classList.toggle("rolling", !done);
      el.innerHTML = `<div class="dlabel">${label}</div>${r.dice
        .map((d) => `<span>${faces[done ? d : 1 + Math.floor(Math.random() * 6)]}</span>`)
        .join("")}`;
      if (done) clearInterval(timer);
    }, 70);
  }
}
