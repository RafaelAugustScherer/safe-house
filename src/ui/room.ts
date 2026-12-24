import { BOXES, COLUMNS, SAFE, cell, parse, type Position } from "../engine/board";
import { def, weapon, vehicle as vehicleDef, type CardId } from "../engine/cards";
import {
  ITEM_LIMIT, NeedDice, RuleError, apply, canPassBy, hasItem, legalDrives, legalSteps, playersNear, rideCandidates, walkieTargets, weaponLimit,
} from "../engine/engine";
import { PLAYER_COLORS, type Action, type GameState, type Player, type PlayerColor } from "../engine/types";
import { sendAction, watchRoom } from "../net/rooms";
import { BoardScene } from "../render/scene";
import { DICE_LAND_MS } from "../render/dice";
import { flipNewCards, layoutHand, resetCardFx } from "./cardfx";
import { CARD_TEXT, ERRORS, T, cardName, describe } from "./i18n";
import { announce, esc, keepFocus, savedName, saveName, sr, toast } from "./dom";
import { dieFace, icon, type IconName } from "./icons";
import { langMenu, wireLangMenu } from "./language";
import { swatches } from "./swatches";
import { refreshTooltip } from "./tooltip";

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
  /** The log is a drawer on phones; bigger screens always show it. */
  let logOpen = false;
  let lastLog: string[] | null = null;
  let lastTitle = "";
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
    const el = document.createElement("section");
    el.className = "throwprompt";
    el.setAttribute("aria-label", T.throwDice);
    el.innerHTML = `<span role="status">${esc(text)}</span><button class="primary" data-throw>${T.throwDice}</button><button class="ghost" data-cancel>${T.cancel}</button>`;
    el.querySelector("[data-throw]")!.addEventListener("click", () => scene.throwDice());
    el.querySelector("[data-cancel]")!.addEventListener("click", cancelThrow);
    document.body.appendChild(el);
  }

  window.addEventListener("keydown", (e) => {
    if (e.code === "Escape" && logOpen) return toggleLog(false);
    if (!scene.diceWaiting || (e.target as HTMLElement)?.tagName === "INPUT") return;
    if (e.code === "Space" && !(e.target as HTMLElement)?.closest?.(".throwprompt, .lang")) {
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
      ui.innerHTML = `<main class="panel center"><h1>${T.roomNotFound}</h1><a class="button" href="#/">${icon("left")}${T.back}</a></main>`;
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

  function freeColumns(s: GameState) {
    const taken = s.order.map((id) => s.players[id].column);
    return COLUMNS.map((_, i) => i).filter((i) => !taken.includes(i));
  }

  function updateHighlights(s: GameState) {
    const mine = s.turn.playerId === uid;
    if (!mine) return scene.setHighlights([], "move");
    if (s.turn.phase === "chooseColumn") {
      scene.setHighlights(freeColumns(s).map((i) => cell(i, 0)), "column");
    } else if (s.turn.phase === "move") scene.setHighlights(legalSteps(s, uid), "move");
    else if (s.turn.phase === "vehicle") scene.setHighlights(legalDrives(s, uid), "drive");
    else scene.setHighlights([], "move");
  }

  function renderJoin(s: GameState) {
    const taken = s.order.map((id) => s.players[id].color);
    const free = PLAYER_COLORS.filter((c) => !taken.includes(c));
    ui.innerHTML = `
      <main class="panel center">
        <div class="langrow">${langMenu()}</div>
        <h1>${esc(T.joinRoom(s.players[s.hostId]?.name ?? ""))}</h1>
        <label>${T.yourName} <input id="name" maxlength="20" value="${esc(savedName())}"/></label>
        <div class="btns"><button id="join" class="primary" ${free.length ? "" : "disabled"}>${free.length ? T.join : T.roomFull}</button>
        <a class="button ghost" href="#/">${icon("left")}${T.back}</a></div>
      </main>`;
    wireLangMenu(ui);
    ui.querySelector("#join")!.addEventListener("click", () => {
      const n = ui.querySelector<HTMLInputElement>("#name")!.value.trim();
      if (!n) return toast(T.typeName);
      saveName(n);
      act({ type: "join", name: n, color: free[0] } as Distributive<Action>);
    });
  }

  // ------------------------------------------------------------ rendering

  function render(s: GameState) {
    keepFocus(ui, ".actions", () => draw(s));
    refreshTooltip();
    speak(s);
  }

  function draw(s: GameState) {
    const me = s.players[uid];
    const status = s.status === "lobby" ? T.statusLobby : s.status === "setup" ? T.statusSetup : s.status === "finished" ? T.statusOver : T.round(s.round);
    ui.innerHTML = `
      <div class="hud">
        <header class="topbar">
          <a href="#/" class="iconbtn" id="back" aria-label="${T.backToRooms}" data-tip="${T.backToRooms}">${icon("left")}</a>
          <h1 class="title">SAFE HOUSE</h1>
          <span class="status">${status}</span>
          <div class="tools">
            ${s.log.length ? `<button class="ghost narrow" id="logtoggle" aria-expanded="${logOpen}" aria-controls="log" aria-label="${T.log}" data-tip="${T.log}">${icon("log")}</button>` : ""}
            ${langMenu()}
            <button class="ghost" id="copy" aria-label="${T.copyInvite}" data-tip="${T.copyInvite}">${icon("link")}<span class="wide">${T.copyInvite}</span></button>
          </div>
        </header>
        <aside class="players" aria-label="${T.players}"><ul>${s.order.map((id) => playerRow(s, s.players[id])).join("")}</ul></aside>
        ${s.log.length ? `<aside class="log ${logOpen ? "open" : ""}" id="log" aria-label="${T.log}" tabindex="0">
          <button class="ghost narrow" id="logclose" aria-label="${T.close}">${icon("close")}</button>
          ${s.log.slice(-40).map((e) => `<p>${esc(describe(e, name))}</p>`).reverse().join("")}</aside>` : ""}
        <section id="dice" class="dice" aria-label="${T.dice}"></section>
        ${me && s.status !== "lobby" ? `<section class="hand" aria-label="${T.yourHand}">${hand(s, me)}</section>` : ""}
        <main class="actions" tabindex="-1">${s.status === "lobby" ? lobby(s) : actions(s, me)}</main>
      </div>`;
    wire(s);
    flipNewCards(ui);
    layoutHand(ui);
  }

  /** Tells screen readers what just happened and what the player can do now. */
  function speak(s: GameState) {
    const lines = s.log.map((e) => describe(e, name));
    const title = ui.querySelector(".actions h2")?.textContent ?? "";
    const known = lastLog?.at(-1);
    const from = lastLog === null ? lines.length : known === undefined ? 0 : lines.lastIndexOf(known) + 1;
    const news = lines.slice(from);
    if (title && title !== lastTitle) news.push(title);
    lastLog = lines;
    lastTitle = title;
    if (news.length) announce(news.join(" "));
  }

  function toggleLog(open: boolean) {
    logOpen = open;
    ui.querySelector("#log")?.classList.toggle("open", open);
    ui.querySelector("#logtoggle")?.setAttribute("aria-expanded", String(open));
    ui.querySelector<HTMLElement>(open ? "#logclose" : "#logtoggle")?.focus();
  }

  /** An icon with its value: the icon's meaning is in the tooltip and in text for screen readers. */
  const stat = (name: IconName, value: string, tip: string, cls = "") =>
    `<span class="stat ${cls}" data-tip="${esc(tip)}">${icon(name)}${value ? `<span aria-hidden="true">${value}</span>` : ""}${sr(tip)}</span>`;

  const infection = (p: Player) => (p.infected ? stat("infected", String(p.infected), T.tipInfected(p.infected), "inf") : "");

  function playerRow(s: GameState, p: Player) {
    const turn = s.turn.playerId === p.id && s.status !== "lobby" && s.status !== "finished";
    const where: [IconName, string, string] =
      p.status === "dead" ? ["dead", `<span class="unit">${T.dead}</span>`, T.tipDead]
      : p.pos === SAFE ? ["safe", T.safe, T.tipSafe]
      : p.pos ? ["place", p.pos, T.tipPlace(p.pos[0], String(parse(p.pos).row))]
      : ["place", "–", T.tipNoPlace];
    const cards = p.items.length + p.weapons.length;
    const all = [p.name, p.id === s.hostId ? T.tipHost : "", where[2], T.tipHelp(p.helpPoints), T.tipCards(cards), p.infected ? T.tipInfected(p.infected) : ""];
    return `<li class="prow ${turn ? "turn" : ""} ${p.status}" tabindex="0" data-key="player-${esc(p.id)}" data-tip-focus="${esc(all.filter(Boolean).join("\n"))}" ${turn ? `aria-current="true"` : ""}>
      <span class="pname"><span class="dot ${p.color}"></span><b>${esc(p.name)}</b>${p.id === uid ? `<span class="you">(${T.you})</span>` : ""}${
        p.id === s.hostId ? stat("host", "", T.tipHost, "gold") : ""}${s.winnerId === p.id ? stat("winner", "", T.tipWinner, "gold") : ""}${infection(p)}</span>
      <span class="meta">${stat(...where)}${stat("help", `${p.helpPoints}<span class="unit"> ${T.hp}</span>`, T.tipHelp(p.helpPoints))}${stat("cards", String(cards), T.tipCards(cards))}</span>
    </li>`;
  }

  function lobby(s: GameState) {
    const me = s.players[uid];
    return `<h2>${T.lobby(s.order.length)}</h2>
      <p>${T.lobbyHelp}</p>
      ${me ? swatches(me.color, s.order.map((id) => s.players[id].color)) : ""}
      ${s.hostId === uid ? button("start", T.startGame, { cls: "primary" }) : `<p class="muted">${T.waitingHost}</p>`}
      ${button("leave", T.leaveRoom, { cls: "ghost" })}`;
  }

  /** An action button. `key` finds it again after a redraw, to keep keyboard focus on it. */
  function button(act: string, label: string, o: { cls?: string; icon?: IconName; to?: string; card?: string; tip?: string; aria?: string; key?: string } = {}) {
    const attr = (k: string, v?: string) => (v ? ` ${k}="${esc(v)}"` : "");
    return `<button class="${o.cls ?? ""}" data-act="${act}"${attr("data-key", o.key ?? [act, o.card, o.to].filter(Boolean).join("-"))}${attr("data-to", o.to)}${attr("data-card", o.card)}${attr("data-tip", o.tip)}${attr("aria-label", o.aria)}>${
      o.icon ? icon(o.icon) : ""}<span>${esc(label)}</span></button>`;
  }

  /** One button per space the player may go to, for playing without clicking the board. */
  function spaceButtons(from: Position, spaces: Position[]) {
    const dir = (to: Position): "left" | "up" | "right" => {
      const d = to === SAFE ? 0 : parse(to).col - parse(from).col;
      return d < 0 ? "left" : d > 0 ? "right" : "up";
    };
    const order = ["left", "up", "right"];
    return `<div class="btns spaces">${[...spaces]
      .sort((a, b) => order.indexOf(dir(a)) - order.indexOf(dir(b)))
      .map((to) => button("go", to === SAFE ? T.safeHouse : to, { icon: dir(to), to, key: `go-${dir(to)}`, aria: to === SAFE ? T.safeHouse : T.space(to) }))
      .join("")}</div>`;
  }

  function actions(s: GameState, me: Player | undefined): string {
    if (s.status === "finished") {
      return `<h2>${s.winnerId ? esc(T.wins(name(s.winnerId))) : T.nobody}</h2>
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
        return `<h2>${what}</h2>${button("accept", T.accept, { cls: "primary" })}${button("decline", T.decline)}`;
      }
      return `<p class="muted">${esc(T.waitingAnswer(name(o.to)))}</p>`;
    }
    if (t.phase === "initRoll") {
      return t.pending[0] === uid
        ? `<h2>${T.rollOrder}</h2>${button("initRoll", T.roll, { cls: "primary", icon: "dice" })}`
        : `<p class="muted">${esc(T.waitingRoll(name(t.pending[0])))}</p>`;
    }
    if (t.playerId !== uid) return `<p class="muted">${esc(T.theirTurn(name(t.playerId)))}</p>`;

    const common = commonActions(s, me);
    switch (t.phase) {
      case "chooseColumn":
        return `<h2>${T.chooseColumn}</h2><p>${T.chooseColumnHelp}</p><div class="btns columns">${freeColumns(s)
          .map((i) => button("go", COLUMNS[i], { to: cell(i, 0), aria: T.column(COLUMNS[i]) }))
          .join("")}</div>`;
      case "roll":
        return `<h2>${T.yourTurn}</h2>${button("roll", T.rollMove, { cls: "primary", icon: "dice" })}${common}`;
      case "move":
        return `<h2>${T.stepsLeft(t.stepsLeft)}</h2><p>${T.moveHelp}</p>${spaceButtons(me.pos!, legalSteps(s, uid))}${firstAid(me)}`;
      case "combat": {
        const th = t.threats[0];
        const horde = th.kind === "horde";
        const opts = me.weapons
          .map((w) => {
            const d = weapon(w);
            const need = horde ? d.horde : d.zombie;
            const odds = need ? Math.round((1 - ((6 - need) / 6) ** 2) * 100) : 0;
            return button("fight", `${cardName(w)} · ${need ? `${need === 1 ? "1" : `1-${need}`} (${odds}%)` : T.noChance}`, {
              cls: odds ? "primary" : "danger", icon: "dice", card: w, tip: need ? T.tipOdds(need, odds) : T.tipNoOdds,
            });
          })
          .join("");
        return `<h2>${horde ? T.hordeAttacks : th.kind === "tentZombie" ? T.tentZombie : T.zombieAttacks}</h2>
          <p>${horde ? T.hordeHelp : T.zombieHelp}</p>
          ${opts}${!horde && hasItem(me, "map") ? button("map", T.hideMap, { icon: "map" }) : ""}${firstAid(me)}`;
      }
      case "loot": {
        const box = BOXES.includes(me.pos as string) && !s.openedBoxes.includes(me.pos as string);
        const walkOn = canPassBy(s, uid);
        const notes = [walkOn ? T.openKeepsMove : "", t.threats.length ? T.monsterWaits : ""].filter(Boolean).join(" ");
        const extra = `${notes ? `<p class="muted">${notes}</p>` : ""}${walkOn ? button("passBy", T.walkOn(t.stepsLeft), { icon: "walk" }) : ""}`;
        return box
          ? `<h2>${T.boxTitle}</h2><p>${T.boxHelp}${hasItem(me, "crowbar") ? T.crowbarQuiet : T.noisy}</p>${button("loot", T.openBox, { cls: "primary", icon: "box" })}${extra}`
          : `<h2>${T.tentTitle}</h2><p>${T.tentHelp}</p>${button("loot", T.searchTent, { cls: "primary", icon: "tent" })}${extra}`;
      }
      case "vehicle": {
        const v = t.vehicle!;
        const vd = vehicleDef(v.card);
        const riders = rideCandidates(s, uid)
          .map((p) => button("ride", T.rideTo(p.name), { icon: "ride", to: p.id }))
          .join("");
        return `<h2>${cardName(v.card)}: ${T.stepsLeft(v.stepsLeft)}</h2>
          <p>${T.driveHelp(vd.pass)}</p>
          ${v.passengers.length ? `<p>${T.passengers}: ${v.passengers.map((id) => esc(name(id))).join(", ")}</p>` : ""}
          ${spaceButtons(me.pos!, legalDrives(s, uid))}${riders}${button("park", T.stopHere)}`;
      }
      case "discard":
        return `<h2>${T.tooMuch}</h2><p>${T.tooMuchHelp(ITEM_LIMIT, weaponLimit(me))}</p>`;
      case "actions":
        return `<h2>${T.endOfMove}</h2>${common}${button("end", T.endTurn, { cls: "primary" })}`;
      default:
        return "";
    }
  }

  function firstAid(me: Player) {
    return me.infected && hasItem(me, "firstAid") ? button("heal", T.useFirstAid, { icon: "firstAid" }) : "";
  }

  function commonActions(s: GameState, me: Player) {
    const near = playersNear(s, uid);
    const walkie = walkieTargets(s, uid)
      .map((p) => button("walkie", T.askWalkie(p.name), { icon: "walkie", to: p.id }))
      .join("");
    let give = "";
    if (selected && near.length) {
      give = near
        .map(
          (p) =>
            button("give", T.give(cardName(selected!), p.name), { icon: "give", to: p.id, tip: T.tipGive(p.name) }) +
            button("trade", T.tradeWith(p.name), { icon: "trade", to: p.id }),
        )
        .join("");
    } else if (near.length) give = `<p class="muted">${esc(T.selectCard(near.map((p) => p.name).join(", ")))}</p>`;
    let trade = "";
    if (tradeFor) {
      const other = s.players[tradeFor.to];
      trade = `<div class="tradebox"><p>${esc(T.pickTheirCard(other.name))}</p><div class="btns">${[...other.items, ...other.weapons]
        .map((c) => button("tradeFor", cardName(c), { card: c }))
        .join("") || `<p class="muted">${T.theyNoCards}</p>`}</div></div>`;
    }
    return firstAid(me) + walkie + give + trade;
  }

  function hand(s: GameState, me: Player) {
    const cards = [...me.items, ...me.weapons];
    const discarding = s.turn.phase === "discard" && s.turn.playerId === uid;
    return `<div class="handlabel">${T.handLabel(me.items.length, ITEM_LIMIT, me.weapons.length, weaponLimit(me))}${discarding ? `<span class="you"> · <b>${T.clickDrop}</b></span>` : ""}</div>
      <div class="cards">${cards.map((c) => cardHtml(c, me, discarding)).join("") || `<p class="muted">${T.noCards}</p>`}</div>`;
  }

  function cardHtml(id: CardId, me: Player, discarding: boolean) {
    const d = def(id);
    const key = id.split("#")[0];
    const left = 2 - (me.weaponUses[id] ?? 0);
    const text = CARD_TEXT[key]?.text ?? "";
    const label = [cardName(id), text, d.kind === "weapon" ? T.usesLeft(left) : ""].filter(Boolean).join(". ");
    const uses = d.kind === "weapon" ? `<span class="uses" data-left="×${left}"><span class="long">${T.usesLeft(left)}</span></span>` : "";
    return `<button class="card ${d.kind} ${selected === id ? "sel" : ""} ${discarding ? "discard" : ""}" data-act="card" data-key="card-${esc(id)}" data-card="${id}" aria-label="${esc(label)}" aria-pressed="${selected === id}">
      <span class="face">
        <span class="art" style="background-image:url('${import.meta.env.BASE_URL}assets/cards/${key}.png')"></span>
        <span class="cname">${cardName(id)}</span>
        <span class="ctext">${esc(text)}</span>${uses}
      </span>
    </button>`;
  }

  function wire(s: GameState) {
    wireLangMenu(ui);
    ui.querySelector("#logtoggle")?.addEventListener("click", () => toggleLog(!logOpen));
    ui.querySelector("#logclose")?.addEventListener("click", () => toggleLog(false));
    ui.querySelector("#copy")?.addEventListener("click", () => {
      navigator.clipboard?.writeText(location.href);
      toast(T.inviteCopied, "info");
    });
    ui.querySelectorAll<HTMLElement>("[data-act]").forEach((el) =>
      el.addEventListener("click", () => {
        const { act: kind, card, to, color } = el.dataset;
        switch (kind) {
          case "color": return act({ type: "setColor", color: color as PlayerColor });
          case "go": return scene.onCellClick(to as Position);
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
    const label = `<span class="dlabel">${esc(name(r.playerId))} · ${T.rollPurpose[r.purpose] ?? r.purpose}</span>`;
    const faces = (cls = "") => r.dice.map((d) => `<span class="${cls}">${dieFace(d)}</span>`).join("") + sr(T.rolled(r.dice));
    if (r.n === lastRollShown) {
      const inAir = Date.now() < rollLandsAt;
      box.innerHTML = `${label}${inAir ? "" : faces()}`;
      return;
    }
    lastRollShown = r.n;
    const landed = () => {
      rollLandsAt = 0;
      const el = ui.querySelector<HTMLElement>("#dice");
      if (el && lastRollShown === r.n) el.innerHTML = `${label}${faces("landed")}`;
    };
    if (r.playerId === uid && threw) {
      // My own physics dice are already lying on the table
      threw = false;
      return landed();
    }
    box.innerHTML = label;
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
