import { BOXES, COLUMNS, SAFE, cell, type Position } from "../engine/board";
import { def, weapon, vehicle as vehicleDef, type CardId } from "../engine/cards";
import {
  ITEM_LIMIT, NeedDice, RuleError, apply, canPassBy, hasItem, legalDrives, legalSteps, playersNear, rideCandidates, walkieTargets, weaponLimit,
} from "../engine/engine";
import { PLAYER_COLORS, type Action, type GameState, type Player, type PlayerColor } from "../engine/types";
import { sendAction, watchRoom } from "../net/rooms";
import { BoardScene } from "../render/scene";
import { DICE_LAND_MS } from "../render/dice";
import { flipNewCards, layoutHand, resetCardFx } from "./cardfx";
import { CARD_TEXT, ERRORS, T, cardName, describe, langSwitch, wireLangSwitch } from "./i18n";
import { esc, savedName, saveName, toast } from "./dom";

type Distributive<T> = T extends unknown ? Omit<T, "playerId"> : never;

export function showRoom(ui: HTMLElement, uid: string, roomId: string) {
  const scene = new BoardScene(document.getElementById("scene")!);
  resetCardFx();
  let state: GameState | null = null;
  let busy = false;
  /** Number of the last roll animated; -1 until the room's first update (old rolls are not replayed). */
  let lastRollShown = -1;
  let rollLandsAt = 0;
  /** Holding physics dice that have not been thrown yet. */
  let throwing = false;
  /** This player's own throw is lying on the table, so their next roll needs no replay. */
  let threw = false;
  let selected: CardId | null = null;
  let tradeFor: { to: string; give: CardId } | null = null;
  const name = (id: string) => state?.players[id]?.name ?? "?";

  async function act(a: Distributive<Action>) {
    if (busy || throwing) return;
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

  /** How many dice an action still needs: 0 none, -1 the action is illegal anyway. */
  function diceNeeded(a: Distributive<Action>): number {
    try {
      apply(state!, { ...a, playerId: uid } as Action);
      return 0;
    } catch (e) {
      return e instanceof NeedDice ? e.count : -1;
    }
  }

  /**
   * Actions that may roll: the player throws physics dice first (as in Dream Card Game),
   * and the faces that land up are sent with the action. Doubles on a move ask for another throw.
   */
  function actWithDice(a: Distributive<Action>) {
    if (busy || throwing || !state) return;
    const dice: number[] = [];
    const replays: string[] = [];
    const next = () => {
      const need = diceNeeded({ ...a, dice, replays } as Distributive<Action>);
      if (need <= 0) {
        throwing = false;
        throwPrompt(null);
        if (need === 0 && dice.length) threw = true;
        act(dice.length ? ({ ...a, dice, replays } as Distributive<Action>) : a);
        return;
      }
      throwing = true;
      throwPrompt(dice.length ? T.throwAgain : T.throwHelp);
      scene.holdDice(need, (values, replay) => {
        dice.push(...values);
        replays.push(replay);
        throwPrompt(null);
        setTimeout(next, 500);
      });
    };
    next();
  }

  function cancelThrow() {
    scene.cancelDice();
    throwing = false;
    throwPrompt(null);
  }

  /** The "drag the dice" hint with Throw and Cancel buttons; null hides it. */
  function throwPrompt(text: string | null) {
    document.querySelector(".throwprompt")?.remove();
    if (!text) return;
    const el = document.createElement("div");
    el.className = "throwprompt";
    el.innerHTML = `<span>${esc(text)}</span><button class="primary" data-throw>${T.throwDice}</button><button class="ghost" data-cancel>${T.cancel}</button>`;
    el.querySelector("[data-throw]")!.addEventListener("click", () => scene.throwDice());
    el.querySelector("[data-cancel]")!.addEventListener("click", cancelThrow);
    document.body.appendChild(el);
  }

  window.addEventListener("keydown", (e) => {
    if (!scene.diceWaiting || (e.target as HTMLElement)?.tagName === "INPUT") return;
    if (e.code === "Space") {
      e.preventDefault();
      scene.throwDice();
    } else if (e.code === "Escape") cancelThrow();
  });

  scene.onCellClick = (pos: Position) => {
    if (!state) return;
    const phase = state.turn.phase;
    if (phase === "chooseColumn") act({ type: "chooseColumn", column: COLUMNS.indexOf(pos[0] as never) });
    else if (phase === "move") act({ type: "step", to: pos });
    else if (phase === "vehicle") actWithDice({ type: "drive", to: pos });
  };

  if (import.meta.env.DEV) Object.assign(window, { __screenOf: (pos: Position) => scene.screenOf(pos) });

  watchRoom(roomId, (s) => {
    if (!s) {
      ui.innerHTML = `<div class="panel center"><h2>${T.roomNotFound}</h2><a href="#/">${T.back}</a></div>`;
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
        <h2>${esc(T.joinRoom(s.players[s.hostId]?.name ?? ""))}</h2>
        <label>${T.yourName} <input id="name" maxlength="20" value="${esc(savedName())}"/></label>
        <button id="join" class="primary" ${free.length ? "" : "disabled"}>${free.length ? T.join : T.roomFull}</button>
        <a href="#/">${T.back}</a>
      </div>`;
    ui.querySelector("#join")!.addEventListener("click", () => {
      const n = ui.querySelector<HTMLInputElement>("#name")!.value.trim();
      if (!n) return toast(T.typeName);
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
          <a href="#/" class="back" title="${T.leave}">←</a>
          <span class="title">SAFE HOUSE</span>
          <span>${s.status === "lobby" ? T.statusLobby : s.status === "setup" ? T.statusSetup : s.status === "finished" ? T.statusOver : T.round(s.round)}</span>
          ${langSwitch()}<button class="ghost" id="copy">${T.copyInvite}</button>
        </header>
        <aside class="players">${s.order.map((id) => playerRow(s, s.players[id])).join("")}</aside>
        <aside class="log">${s.log.slice(-40).map((e) => `<p>${esc(describe(e, name))}</p>`).reverse().join("")}</aside>
        <section class="actions">${s.status === "lobby" ? lobby(s) : actions(s, me)}</section>
        ${me && s.status !== "lobby" ? `<section class="hand">${hand(s, me)}</section>` : ""}
        <div id="dice" class="dice"></div>
      </div>`;
    wire(s);
    flipNewCards(ui);
    layoutHand(ui);
  }

  function playerRow(s: GameState, p: Player) {
    const turn = s.turn.playerId === p.id && s.status !== "lobby" && s.status !== "finished";
    const where = p.status === "dead" ? T.dead : p.pos === SAFE ? "SAFE" : (p.pos ?? "–");
    return `<div class="prow ${turn ? "turn" : ""} ${p.status}">
      <span class="dot ${p.color}"></span>
      <b>${esc(p.name)}${p.id === uid ? ` (${T.you})` : ""}${p.id === s.hostId ? " ★" : ""}</b>
      <span class="meta">${where} · ❤ ${p.helpPoints} ${T.hp}${p.infected ? ` · <span class="inf">${T.infected(p.infected)}</span>` : ""}</span>
      <span class="meta">🃏 ${p.items.length + p.weapons.length}${s.winnerId === p.id ? " · 🏆" : ""}</span>
    </div>`;
  }

  function lobby(s: GameState) {
    const me = s.players[uid];
    const taken = s.order.map((id) => s.players[id].color);
    return `<h3>${T.lobby(s.order.length)}</h3>
      <p>${T.lobbyHelp}</p>
      ${me ? `<div class="colors">${PLAYER_COLORS.map((c) => `<button class="swatch ${c}${me.color === c ? " on" : ""}" data-act="color" data-color="${c}" ${taken.includes(c) && me.color !== c ? "disabled" : ""}></button>`).join("")}</div>` : ""}
      ${s.hostId === uid ? `<button class="primary" data-act="start">${T.startGame}</button>` : `<p class="muted">${T.waitingHost}</p>`}
      <button class="ghost" data-act="leave">${T.leaveRoom}</button>`;
  }

  function actions(s: GameState, me: Player | undefined): string {
    if (s.status === "finished") {
      return `<h3>${s.winnerId ? esc(T.wins(name(s.winnerId))) : T.nobody}</h3>
        <ol>${s.order
          .map((id) => s.players[id])
          .filter((p) => p.status === "safe")
          .sort((a, b) => b.helpPoints - a.helpPoints || a.safeOrder - b.safeOrder)
          .map((p) => `<li>${esc(T.finalRow(p.name, p.helpPoints, p.safeOrder))}</li>`)
          .join("")}</ol>
        <a class="primary button" href="#/">${T.backToRooms}</a>`;
    }
    const t = s.turn;
    if (!me) return `<p class="muted">${T.watching}</p>`;
    if (t.phase === "offer" && t.offer) {
      const o = t.offer;
      if (o.to === uid) {
        const what =
          o.type === "ride" ? esc(T.offerRide(name(o.from)))
          : o.type === "walkie" ? esc(T.offerWalkie(name(o.from)))
          : esc(T.offerTrade(name(o.from), cardName(o.give), cardName(o.take)));
        return `<h3>${what}</h3><button class="primary" data-act="accept">${T.accept}</button><button data-act="decline">${T.decline}</button>`;
      }
      return `<p class="muted">${esc(T.waitingAnswer(name(o.to)))}</p>`;
    }
    if (t.phase === "initRoll") {
      return t.pending[0] === uid
        ? `<h3>${T.rollOrder}</h3><button class="primary" data-act="initRoll">${T.roll}</button>`
        : `<p class="muted">${esc(T.waitingRoll(name(t.pending[0])))}</p>`;
    }
    if (t.playerId !== uid) return `<p class="muted">${esc(T.theirTurn(name(t.playerId)))}</p>`;

    const common = commonActions(s, me);
    switch (t.phase) {
      case "chooseColumn":
        return `<h3>${T.chooseColumn}</h3><p>${T.chooseColumnHelp}</p>`;
      case "roll":
        return `<h3>${T.yourTurn}</h3><button class="primary" data-act="roll">${T.rollMove}</button>${common}`;
      case "move":
        return `<h3>${T.stepsLeft(t.stepsLeft)}</h3><p>${T.moveHelp}</p>${firstAid(me)}`;
      case "combat": {
        const th = t.threats[0];
        const horde = th.kind === "horde";
        const opts = me.weapons
          .map((w) => {
            const d = weapon(w);
            const need = horde ? d.horde : d.zombie;
            const odds = need ? Math.round((1 - ((6 - need) / 6) ** 2) * 100) : 0;
            return `<button class="${odds ? "primary" : "danger"}" data-act="fight" data-card="${w}">${cardName(w)} · ${need ? `1-${need} (${odds}%)` : T.noChance}</button>`;
          })
          .join("");
        return `<h3>${horde ? T.hordeAttacks : th.kind === "tentZombie" ? T.tentZombie : T.zombieAttacks}</h3>
          <p>${horde ? T.hordeHelp : T.zombieHelp}</p>
          ${opts}${!horde && hasItem(me, "map") ? `<button data-act="map">${T.hideMap}</button>` : ""}${firstAid(me)}`;
      }
      case "loot": {
        const box = BOXES.includes(me.pos as string) && !s.openedBoxes.includes(me.pos as string);
        const walkOn = canPassBy(s, uid);
        const notes = [walkOn ? T.openKeepsMove : "", t.threats.length ? T.monsterWaits : ""].filter(Boolean).join(" ");
        const extra = `${notes ? `<p class="muted">${notes}</p>` : ""}${walkOn ? `<button data-act="passBy">${T.walkOn(t.stepsLeft)}</button>` : ""}`;
        return box
          ? `<h3>${T.boxTitle}</h3><p>${T.boxHelp}${hasItem(me, "crowbar") ? T.crowbarQuiet : T.noisy}</p><button class="primary" data-act="loot">${T.openBox}</button>${extra}`
          : `<h3>${T.tentTitle}</h3><p>${T.tentHelp}</p><button class="primary" data-act="loot">${T.searchTent}</button>${extra}`;
      }
      case "vehicle": {
        const v = t.vehicle!;
        const vd = vehicleDef(v.card);
        const riders = rideCandidates(s, uid)
          .map((p) => `<button data-act="ride" data-to="${p.id}">${esc(T.rideTo(p.name))}</button>`)
          .join("");
        return `<h3>${cardName(v.card)}: ${T.stepsLeft(v.stepsLeft)}</h3>
          <p>${T.driveHelp(vd.pass)}</p>
          ${v.passengers.length ? `<p>${T.passengers}: ${v.passengers.map((id) => esc(name(id))).join(", ")}</p>` : ""}
          ${riders}<button data-act="park">${T.stopHere}</button>`;
      }
      case "discard":
        return `<h3>${T.tooMuch}</h3><p>${T.tooMuchHelp(ITEM_LIMIT, weaponLimit(me))}</p>`;
      case "actions":
        return `<h3>${T.endOfMove}</h3>${common}<button class="primary" data-act="end">${T.endTurn}</button>`;
      default:
        return "";
    }
  }

  function firstAid(me: Player) {
    return me.infected && hasItem(me, "firstAid") ? `<button data-act="heal">${T.useFirstAid}</button>` : "";
  }

  function commonActions(s: GameState, me: Player) {
    const near = playersNear(s, uid);
    const walkie = walkieTargets(s, uid)
      .map((p) => `<button data-act="walkie" data-to="${p.id}">${esc(T.askWalkie(p.name))}</button>`)
      .join("");
    let give = "";
    if (selected && near.length) {
      give = near
        .map(
          (p) => `<button data-act="give" data-to="${p.id}">${esc(T.give(cardName(selected!), p.name))}</button>
                  <button data-act="trade" data-to="${p.id}">${esc(T.tradeWith(p.name))}</button>`,
        )
        .join("");
    } else if (near.length) give = `<p class="muted">${esc(T.selectCard(near.map((p) => p.name).join(", ")))}</p>`;
    let trade = "";
    if (tradeFor) {
      const other = s.players[tradeFor.to];
      trade = `<div class="tradebox"><p>${esc(T.pickTheirCard(other.name))}</p>${[...other.items, ...other.weapons]
        .map((c) => `<button data-act="tradeFor" data-card="${c}">${cardName(c)}</button>`)
        .join("") || `<p class="muted">${T.theyNoCards}</p>`}</div>`;
    }
    return firstAid(me) + walkie + give + trade;
  }

  function hand(s: GameState, me: Player) {
    const cards = [...me.items, ...me.weapons];
    const discarding = s.turn.phase === "discard" && s.turn.playerId === uid;
    return `<div class="handlabel">${T.handLabel(me.items.length, ITEM_LIMIT, me.weapons.length, weaponLimit(me))}${discarding ? ` · <b>${T.clickDrop}</b>` : ""}</div>
      <div class="cards">${cards.map((c) => cardHtml(c, me, discarding)).join("") || `<p class="muted">${T.noCards}</p>`}</div>`;
  }

  function cardHtml(id: CardId, me: Player, discarding: boolean) {
    const d = def(id);
    const key = id.split("#")[0];
    const uses = d.kind === "weapon" ? `<span class="uses">${T.usesLeft(2 - (me.weaponUses[id] ?? 0))}</span>` : "";
    return `<button class="card ${d.kind} ${selected === id ? "sel" : ""} ${discarding ? "discard" : ""}" data-act="card" data-card="${id}" aria-label="${esc(cardName(id))}">
      <span class="face">
        <span class="art" style="background-image:url('${import.meta.env.BASE_URL}assets/cards/${key}.png')"></span>
        <span class="cname">${cardName(id)}</span>
        <span class="ctext">${esc(CARD_TEXT[key]?.text ?? "")}</span>${uses}
      </span>
    </button>`;
  }

  function wire(s: GameState) {
    wireLangSwitch(ui);
    ui.querySelector("#copy")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(location.href);
      toast(T.inviteCopied);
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
          case "initRoll": return actWithDice({ type: "initRoll" });
          case "roll": return actWithDice({ type: "roll" });
          case "fight": return actWithDice({ type: "fight", weapon: card! });
          case "map": return act({ type: "useMap" });
          case "heal": return act({ type: "useFirstAid" });
          case "loot": return actWithDice({ type: "loot" });
          case "passBy": return act({ type: "passBy" });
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
    if (lastRollShown === -1) lastRollShown = r?.n ?? 0; // opening the room: show, don't replay
    const box = ui.querySelector<HTMLElement>("#dice");
    if (!r || !box) return;
    const faces = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
    const label = `${esc(name(r.playerId))} · ${T.rollPurpose[r.purpose] ?? r.purpose}`;
    if (r.n === lastRollShown) {
      const inAir = Date.now() < rollLandsAt;
      box.innerHTML = `<div class="dlabel">${label}</div>${inAir ? "" : r.dice.map((d) => `<span>${faces[d]}</span>`).join("")}`;
      return;
    }
    lastRollShown = r.n;
    const landed = () => {
      rollLandsAt = 0;
      const el = ui.querySelector<HTMLElement>("#dice");
      if (el && lastRollShown === r.n) el.innerHTML = `<div class="dlabel">${label}</div>${r.dice.map((d) => `<span class="landed">${faces[d]}</span>`).join("")}`;
    };
    if (r.playerId === uid && threw) {
      // My own physics dice are already lying on the table
      threw = false;
      return landed();
    }
    box.innerHTML = `<div class="dlabel">${label}</div>`;
    if (r.replays?.length) {
      // Watch the other player's exact throw
      rollLandsAt = Infinity;
      scene.playThrows(r.replays, landed);
      return;
    }
    // Rolled without physics dice (e.g. an older client): a quick animated throw
    scene.rollDice(r.dice, s.players[r.playerId]?.pos ?? null);
    rollLandsAt = Date.now() + DICE_LAND_MS;
    setTimeout(landed, DICE_LAND_MS);
  }
}
