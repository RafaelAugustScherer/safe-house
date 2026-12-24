// All player-facing text, in English and Brazilian Portuguese.
import type { LogEntry } from "../engine/types";

export type Lang = "en" | "pt";
const KEY = "safehouse:lang";

export const lang: Lang = ((): Lang => {
  const saved = localStorage.getItem(KEY);
  if (saved === "en" || saved === "pt") return saved;
  return navigator.language.toLowerCase().startsWith("pt") ? "pt" : "en";
})();

export function setLang(l: Lang) {
  localStorage.setItem(KEY, l);
  location.reload();
}

/** A small button that switches language. */
export const langSwitch = () =>
  `<button class="ghost lang" data-lang="${lang === "en" ? "pt" : "en"}">${lang === "en" ? "🇧🇷 Português" : "🇺🇸 English"}</button>`;

export function wireLangSwitch(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>("[data-lang]").forEach((b) =>
    b.addEventListener("click", () => setLang(b.dataset.lang as Lang)),
  );
}

type Card = { name: string; text: string };
const CARDS: Record<Lang, Record<string, Card>> = {
  en: {
    firstAid: { name: "First Aid", text: "Cures an infection caused by a zombie. One use." },
    crowbar: { name: "Crowbar", text: "Open boxes without making noise." },
    walkie: { name: "Walkie-talkie", text: "If another survivor ahead of you has one, they can pull you up to their position (they earn a help point). Works from the Safe House too." },
    backpack: { name: "Backpack", text: "You can carry two weapons." },
    map: { name: "Map", text: "Hide from one zombie attack. Does not work on the horde. One use." },
    glock: { name: "Glock-18", text: "Firearm. Zombie: 1-2 on either die. Horde: no chance." },
    ak47: { name: "AK-47", text: "Firearm. Zombie: 1-4 on either die. Horde: 1-2." },
    m1: { name: "M1 Rifle", text: "Firearm. Zombie: 1-5 on either die. Horde: 1-3." },
    shotgun: { name: "Shotgun", text: "Firearm. Zombie: 1-3 on either die. Horde: 1." },
    chainsaw: { name: "Chainsaw", text: "Melee, loud. Zombie: 1-2 on either die. Horde: no chance." },
    survivalKnife: { name: "Survival Knife", text: "Melee. Zombie: 1-2 on either die. Horde: no chance." },
    shovel: { name: "Shovel", text: "Melee. Zombie: 1-2 on either die. Horde: no chance." },
    bat: { name: "Baseball Bat", text: "Melee. Zombie: 1-2 on either die. Horde: no chance." },
    kitchenKnife: { name: "Kitchen Knife", text: "Melee. Zombie: 1-2 on either die. Horde: no chance." },
    axe: { name: "Axe", text: "Melee. Zombie: 1-3 on either die. Horde: no chance." },
    machete: { name: "Machete", text: "Melee. Zombie: 1-2 on either die. Horde: no chance." },
    motorcycle: { name: "Motorcycle", text: "Up to 4 spaces now. Pass a zombie on 1-2. Carries 1 passenger. Loud." },
    bicycle: { name: "Bicycle", text: "Up to 5 spaces now. Pass a zombie on 1-2. Silent." },
    buggy: { name: "Buggy", text: "Up to 5 spaces now. Pass a zombie on 1-3. Carries 1 passenger. Loud." },
    tractor: { name: "Tractor", text: "Up to 3 spaces now. Pass a zombie on 1-5. Loud." },
    pickup: { name: "Pickup", text: "Up to 4 spaces now. Pass a zombie on 1-4. Carries 2 passengers. Loud." },
  },
  pt: {
    firstAid: { name: "Primeiros Socorros", text: "Cura uma infecção causada por zumbi. Uso único." },
    crowbar: { name: "Pé de Cabra", text: "Abre caixas sem fazer barulho." },
    walkie: { name: "Walkie-talkie", text: "Se outro sobrevivente à sua frente tiver um, ele pode te puxar até a posição dele (ele ganha 1 ponto de ajuda). Funciona também da Casa Segura." },
    backpack: { name: "Mochila", text: "Você pode carregar duas armas." },
    map: { name: "Mapa", text: "Esconda-se de um ataque de zumbi. Não funciona contra a horda. Uso único." },
    glock: { name: "Glock-18", text: "Arma de fogo. Zumbi: 1-2 em um dos dados. Horda: sem chance." },
    ak47: { name: "AK-47", text: "Arma de fogo. Zumbi: 1-4 em um dos dados. Horda: 1-2." },
    m1: { name: "Rifle M1", text: "Arma de fogo. Zumbi: 1-5 em um dos dados. Horda: 1-3." },
    shotgun: { name: "Espingarda", text: "Arma de fogo. Zumbi: 1-3 em um dos dados. Horda: 1." },
    chainsaw: { name: "Motosserra", text: "Corpo a corpo, barulhenta. Zumbi: 1-2 em um dos dados. Horda: sem chance." },
    survivalKnife: { name: "Faca de Sobrevivência", text: "Corpo a corpo. Zumbi: 1-2 em um dos dados. Horda: sem chance." },
    shovel: { name: "Pá", text: "Corpo a corpo. Zumbi: 1-2 em um dos dados. Horda: sem chance." },
    bat: { name: "Taco de Beisebol", text: "Corpo a corpo. Zumbi: 1-2 em um dos dados. Horda: sem chance." },
    kitchenKnife: { name: "Faca de Cozinha", text: "Corpo a corpo. Zumbi: 1-2 em um dos dados. Horda: sem chance." },
    axe: { name: "Machado", text: "Corpo a corpo. Zumbi: 1-3 em um dos dados. Horda: sem chance." },
    machete: { name: "Facão", text: "Corpo a corpo. Zumbi: 1-2 em um dos dados. Horda: sem chance." },
    motorcycle: { name: "Motocicleta", text: "Até 4 casas agora. Passa por zumbi com 1-2. Leva 1 passageiro. Barulhenta." },
    bicycle: { name: "Bicicleta", text: "Até 5 casas agora. Passa por zumbi com 1-2. Silenciosa." },
    buggy: { name: "Buggy", text: "Até 5 casas agora. Passa por zumbi com 1-3. Leva 1 passageiro. Barulhento." },
    tractor: { name: "Trator", text: "Até 3 casas agora. Passa por zumbi com 1-5. Barulhento." },
    pickup: { name: "Caminhonete", text: "Até 4 casas agora. Passa por zumbi com 1-4. Leva 2 passageiros. Barulhenta." },
  },
};

export const CARD_TEXT = CARDS[lang];
export const cardName = (id: string) => CARD_TEXT[id.split("#")[0]]?.name ?? id;

const EN = {
  tagline: "Reach the Safe House alive. Help the others on the way.",
  yourName: "Your name", roomName: "Room name", roomPlaceholder: "Friday night", namePlaceholder: "Survivor",
  createRoom: "Create room", openRooms: "Open rooms", loading: "Loading…", noRooms: "No open rooms. Create one!",
  waiting: "waiting", playing: "playing", typeName: "Type your name first.", defaultRoom: (n: string) => `${n}'s room`,
  roomNotFound: "Room not found", back: "Back", joinRoom: (h: string) => `Join ${h}'s room`, join: "Join", roomFull: "Room full",
  leave: "Leave", copyInvite: "Copy invite link", inviteCopied: "Invite link copied.",
  statusLobby: "Waiting for players", statusSetup: "Setting up", statusOver: "Game over", round: (n: number) => `Round ${n}`,
  you: "you", dead: "dead", hp: "HP", infected: (n: number) => `infected (${n})`,
  lobby: (n: number) => `Lobby (${n}/5)`, lobbyHelp: "Share the invite link with your friends. The host starts the game.",
  startGame: "Start game", waitingHost: "Waiting for the host to start…", leaveRoom: "Leave room",
  wins: (n: string) => `${n} wins!`, nobody: "Nobody made it.",
  finalRow: (n: string, hp: number, o: number) => `${n}: ${hp} help points (arrived #${o})`, backToRooms: "Back to rooms",
  watching: "You are watching this game.",
  offerRide: (n: string) => `${n} offers you a ride.`,
  offerWalkie: (n: string) => `${n} asks you on the walkie-talkie to pull them to your position. You earn 1 help point.`,
  offerTrade: (n: string, give: string, take: string) => `${n} offers their ${give} for your ${take}.`,
  accept: "Accept", decline: "Decline", waitingAnswer: (n: string) => `Waiting for ${n} to answer…`,
  rollOrder: "Roll for turn order", roll: "🎲 Roll", waitingRoll: (n: string) => `Waiting for ${n} to roll…`,
  theirTurn: (n: string) => `${n}'s turn…`, chooseColumn: "Choose your starting column",
  chooseColumnHelp: "Click a highlighted space on the start line.", yourTurn: "Your turn", rollMove: "🎲 Roll to move",
  stepsLeft: (n: number) => `${n} space${n === 1 ? "" : "s"} left`, moveHelp: "Click a highlighted space. You can move forward or sideways.",
  noChance: "no chance", hordeAttacks: "The Zombie Horde attacks!", tentZombie: "A zombie was hiding in the tent!",
  zombieAttacks: "A zombie attacks!", hordeHelp: "Kill it or die.",
  zombieHelp: "Roll two dice; one die in range kills it. Missing with a melee weapon is death, with a firearm you kill it but get infected.",
  hideMap: "🗺 Hide with the Map", boxTitle: "A supply box", boxHelp: "1-3 item, 4-6 weapon.",
  crowbarQuiet: " Your crowbar keeps it quiet.", noisy: " Without a crowbar it makes noise!", openBox: "📦 Open the box",
  tentTitle: "A tent", tentHelp: "1-2 item, 3 zombie, 4-5 weapon, 6 vehicle.", searchTent: "⛺ Search the tent",
  walkOn: (n: number) => `👣 Walk on (${n} left)`, openKeepsMove: "You keep the spaces left.",
  monsterWaits: "The zombie next to you comes after.",
  rideTo: (n: string) => `Offer a ride to ${n}`,
  driveHelp: (p: number) => `Click a highlighted space. Driving through a zombie needs 1-${p} on a die or you get infected.`,
  passengers: "Passengers", stopHere: "Stop here", tooMuch: "Too much to carry",
  tooMuchHelp: (i: number, w: number) => `You can carry ${i} items and ${w} weapon${w > 1 ? "s" : ""}. Click a card in your hand to drop it.`,
  endOfMove: "End of your move", endTurn: "End turn", useFirstAid: "🩹 Use First Aid",
  askWalkie: (n: string) => `📻 Ask ${n} to pull you up`, give: (c: string, n: string) => `Give ${c} to ${n} (+1 HP)`,
  tradeWith: (n: string) => `Trade it with ${n}…`, selectCard: (ns: string) => `Select a card in your hand to give or trade it to ${ns}.`,
  pickTheirCard: (n: string) => `Pick ${n}'s card to ask for:`, noCards: "No cards.", theyNoCards: "They have no cards.",
  handLabel: (i: number, il: number, w: number, wl: number) => `Items ${i}/${il} · Weapons ${w}/${wl}`,
  clickDrop: "click a card to drop it", usesLeft: (n: number) => `${n} use${n === 1 ? "" : "s"} left`,
  throwHelp: "Drag the dice and let go, or press Space", throwAgain: "Doubles! Throw again", throwDice: "Throw", cancel: "Cancel",
  rollPurpose: { init: "turn order", move: "move", box: "box", tent: "tent", fight: "fight", pass: "zombie pass" } as Record<string, string>,
  couldNotConnect: "Could not connect",
};
type Strings = typeof EN;

const PT: Strings = {
  tagline: "Chegue vivo à Casa Segura. Ajude os outros no caminho.",
  yourName: "Seu nome", roomName: "Nome da sala", roomPlaceholder: "Sexta à noite", namePlaceholder: "Sobrevivente",
  createRoom: "Criar sala", openRooms: "Salas abertas", loading: "Carregando…", noRooms: "Nenhuma sala aberta. Crie uma!",
  waiting: "aguardando", playing: "jogando", typeName: "Digite seu nome primeiro.", defaultRoom: (n) => `Sala de ${n}`,
  roomNotFound: "Sala não encontrada", back: "Voltar", joinRoom: (h) => `Entrar na sala de ${h}`, join: "Entrar", roomFull: "Sala cheia",
  leave: "Sair", copyInvite: "Copiar link de convite", inviteCopied: "Link de convite copiado.",
  statusLobby: "Aguardando jogadores", statusSetup: "Preparando", statusOver: "Fim de jogo", round: (n) => `Rodada ${n}`,
  you: "você", dead: "morto", hp: "PA", infected: (n) => `infectado (${n})`,
  lobby: (n) => `Sala de espera (${n}/5)`, lobbyHelp: "Compartilhe o link de convite com seus amigos. O anfitrião inicia o jogo.",
  startGame: "Iniciar jogo", waitingHost: "Aguardando o anfitrião iniciar…", leaveRoom: "Sair da sala",
  wins: (n) => `${n} venceu!`, nobody: "Ninguém sobreviveu.",
  finalRow: (n, hp, o) => `${n}: ${hp} pontos de ajuda (chegou em #${o})`, backToRooms: "Voltar às salas",
  watching: "Você está assistindo a esta partida.",
  offerRide: (n) => `${n} está te oferecendo uma carona.`,
  offerWalkie: (n) => `${n} pede pelo walkie-talkie para você puxá-lo até a sua posição. Você ganha 1 ponto de ajuda.`,
  offerTrade: (n, give, take) => `${n} oferece ${give} em troca de ${take}.`,
  accept: "Aceitar", decline: "Recusar", waitingAnswer: (n) => `Aguardando a resposta de ${n}…`,
  rollOrder: "Role para definir a ordem", roll: "🎲 Rolar", waitingRoll: (n) => `Aguardando ${n} rolar…`,
  theirTurn: (n) => `Vez de ${n}…`, chooseColumn: "Escolha sua coluna inicial",
  chooseColumnHelp: "Clique em uma casa destacada na linha de partida.", yourTurn: "Sua vez", rollMove: "🎲 Rolar para andar",
  stepsLeft: (n) => `${n} casa${n === 1 ? "" : "s"} restante${n === 1 ? "" : "s"}`, moveHelp: "Clique em uma casa destacada. Você pode andar para frente ou para os lados.",
  noChance: "sem chance", hordeAttacks: "A Horda Zumbi ataca!", tentZombie: "Havia um zumbi escondido na barraca!",
  zombieAttacks: "Um zumbi ataca!", hordeHelp: "Mate-a ou morra.",
  zombieHelp: "Role dois dados; um dado no intervalo mata o zumbi. Errar com arma corpo a corpo é morte; com arma de fogo você mata, mas fica infectado.",
  hideMap: "🗺 Esconder-se com o Mapa", boxTitle: "Uma caixa de suprimentos", boxHelp: "1-3 item, 4-6 arma.",
  crowbarQuiet: " Seu pé de cabra evita o barulho.", noisy: " Sem pé de cabra, faz barulho!", openBox: "📦 Abrir a caixa",
  tentTitle: "Uma barraca", tentHelp: "1-2 item, 3 zumbi, 4-5 arma, 6 veículo.", searchTent: "⛺ Revistar a barraca",
  walkOn: (n) => `👣 Seguir andando (${n} restante${n === 1 ? "" : "s"})`, openKeepsMove: "Você mantém as casas restantes.",
  monsterWaits: "O zumbi ao seu lado vem depois.",
  rideTo: (n) => `Oferecer carona a ${n}`,
  driveHelp: (p) => `Clique em uma casa destacada. Passar por um zumbi exige 1-${p} em um dado, senão você é infectado.`,
  passengers: "Passageiros", stopHere: "Parar aqui", tooMuch: "Carga demais",
  tooMuchHelp: (i, w) => `Você pode carregar ${i} itens e ${w} arma${w > 1 ? "s" : ""}. Clique em uma carta da sua mão para descartá-la.`,
  endOfMove: "Fim do movimento", endTurn: "Encerrar a vez", useFirstAid: "🩹 Usar Primeiros Socorros",
  askWalkie: (n) => `📻 Pedir para ${n} te puxar`, give: (c, n) => `Dar ${c} para ${n} (+1 PA)`,
  tradeWith: (n) => `Trocar com ${n}…`, selectCard: (ns) => `Selecione uma carta da sua mão para dar ou trocar com ${ns}.`,
  pickTheirCard: (n) => `Escolha a carta de ${n} que você quer:`, noCards: "Sem cartas.", theyNoCards: "Não tem cartas.",
  handLabel: (i, il, w, wl) => `Itens ${i}/${il} · Armas ${w}/${wl}`,
  clickDrop: "clique em uma carta para descartar", usesLeft: (n) => `${n} uso${n === 1 ? "" : "s"} restante${n === 1 ? "" : "s"}`,
  throwHelp: "Arraste os dados e solte, ou aperte Espaço", throwAgain: "Dados iguais! Jogue de novo", throwDice: "Jogar", cancel: "Cancelar",
  rollPurpose: { init: "ordem", move: "movimento", box: "caixa", tent: "barraca", fight: "combate", pass: "passar zumbi" },
  couldNotConnect: "Não foi possível conectar",
};

export const T: Strings = lang === "pt" ? PT : EN;

const ERR: Record<Lang, Record<string, string>> = {
  en: {
    notYourTurn: "It's not your turn.", wrongPhase: "You can't do that right now.", columnTaken: "That column is taken.",
    illegalStep: "You can't move there.", mustOpen: "You have no spaces left to walk on.", illegalDrive: "You can't drive there.", tooFar: "You must be within one space of that survivor.",
    theirHandsFull: "Their hands are full.", handsFull: "That trade would go over a carry limit.", roomFull: "This room is full.",
    alreadyStarted: "This game has already started.", colorTaken: "That colour is taken.", notCommitted: "Someone else acted first, try again.", badDice: "Those dice don't look right, throw again.", extraDice: "The game changed while you threw, try again.",
  },
  pt: {
    notYourTurn: "Não é a sua vez.", wrongPhase: "Você não pode fazer isso agora.", columnTaken: "Essa coluna já foi escolhida.",
    illegalStep: "Você não pode andar para lá.", mustOpen: "Você não tem mais casas para seguir andando.", illegalDrive: "Você não pode dirigir para lá.", tooFar: "Você precisa estar a uma casa desse sobrevivente.",
    theirHandsFull: "As mãos dele estão cheias.", handsFull: "Essa troca passaria do limite de carga.", roomFull: "Esta sala está cheia.",
    alreadyStarted: "Esta partida já começou.", colorTaken: "Essa cor já foi escolhida.", notCommitted: "Alguém agiu antes, tente de novo.", badDice: "Esses dados não parecem certos, jogue de novo.", extraDice: "O jogo mudou enquanto você jogava, tente de novo.",
  },
};
export const ERRORS = ERR[lang];

type Names = (id: string) => string;
type P = Record<string, string | number>;

const LOG: Record<Lang, (k: string, p: P, who: string, card: string, name: Names) => string | null> = {
  en: (k, p, who, card, name) => ({
    started: "The game has started. Roll for turn order.",
    initRoll: `${who} rolled ${p.value} for turn order.`,
    initTie: "Tie! The tied survivors roll again.",
    draw: `${who} got ${card}.`,
    deckEmpty: `${who} found nothing: the ${p.kind} pack is empty.`,
    doubles: `${who} rolled double ${p.value} and rolls again.`,
    rolled: `${who} rolled ${p.a} and ${p.b}: ${p.steps} space${p.steps === 1 ? "" : "s"}.`,
    zombieKilled: `${who} killed a zombie with the ${card}.`,
    meleeMiss: `${who} missed with the ${card} and was devoured.`,
    zombieKillsUnarmed: `${who} had no weapon and was devoured by a zombie.`,
    hordeKillsUnarmed: `${who} had no weapon and was torn apart by the horde.`,
    hordeKilled: `${who} wiped out a Zombie Horde with the ${card}!`,
    hordeWins: `${who} could not stop the horde.`,
    infected: `${who} is infected! Use First Aid within 2 rounds.`,
    infectionWarning: `${who} feels the infection spreading: last turn to heal.`,
    infectionDeath: `${who} died of the infection.`,
    healed: `${who} used First Aid and is cured.`,
    autoEnd: `${who} has nothing left to do: turn over.`,
    respawn: `${who} died and starts again from the start line.`,
    dead: `${who} died. Someone already reached the Safe House, so there is no restart.`,
    safe: `${who} reached the Safe House! (#${p.order})`,
    sound: `${who} made noise. The horde moves closer…`,
    hordeMoves: `The horde moves from ${p.from} to ${p.to}.`,
    hid: `${who} used the Map and hid from the zombie.`,
    weaponWornOut: `${who}'s ${card} is worn out.`,
    openBox: `${who} opened a box (rolled ${p.value}).`,
    searchTent: `${who} searched a tent (rolled ${p.value}${p.value === 3 ? ": a zombie!" : ""}).`,
    discard: `${who} dropped the ${card}.`,
    gave: `${who} gave the ${card} to ${name(String(p.to))} (+1 help point).`,
    accepted: `${who} accepted the ${p.type}.`,
    declined: `${who} declined the ${p.type}.`,
    passedZombie: `${who} drove past a zombie unharmed.`,
    park: `${who} left the ${card} behind.`,
    left: `${who} left the game.`,
    gameOver: p.winner ? `Game over! ${name(String(p.winner))} wins.` : "Game over! Nobody made it.",
  })[k] ?? null,
  pt: (k, p, who, card, name) => {
    const offer: Record<string, string> = { ride: "a carona", trade: "a troca", walkie: "o pedido do walkie-talkie" };
    const pack: Record<string, string> = { item: "itens", weapon: "armas", vehicle: "veículos" };
    return ({
      started: "A partida começou. Rolem para definir a ordem.",
      initRoll: `${who} tirou ${p.value} para a ordem.`,
      initTie: "Empate! Os empatados rolam de novo.",
      draw: `${who} pegou ${card}.`,
      deckEmpty: `${who} não achou nada: o baralho de ${pack[String(p.kind)]} está vazio.`,
      doubles: `${who} tirou dois ${p.value} e rola de novo.`,
      rolled: `${who} tirou ${p.a} e ${p.b}: ${p.steps} casa${p.steps === 1 ? "" : "s"}.`,
      zombieKilled: `${who} matou um zumbi com ${card}.`,
      meleeMiss: `${who} errou com ${card} e foi devorado.`,
      zombieKillsUnarmed: `${who} estava desarmado e foi devorado por um zumbi.`,
      hordeKillsUnarmed: `${who} estava desarmado e foi destroçado pela horda.`,
      hordeKilled: `${who} acabou com uma Horda Zumbi usando ${card}!`,
      hordeWins: `${who} não conseguiu deter a horda.`,
      infected: `${who} está infectado! Use Primeiros Socorros em até 2 rodadas.`,
      infectionWarning: `${who} sente a infecção se espalhar: última vez para se curar.`,
      infectionDeath: `${who} morreu da infecção.`,
      healed: `${who} usou Primeiros Socorros e está curado.`,
      autoEnd: `${who} não tem mais nada a fazer: fim da vez.`,
      respawn: `${who} morreu e recomeça da linha de partida.`,
      dead: `${who} morreu. Alguém já chegou à Casa Segura, então não há recomeço.`,
      safe: `${who} chegou à Casa Segura! (#${p.order})`,
      sound: `${who} fez barulho. A horda se aproxima…`,
      hordeMoves: `A horda se move de ${p.from} para ${p.to}.`,
      hid: `${who} usou o Mapa e se escondeu do zumbi.`,
      weaponWornOut: `${card} de ${who} se desgastou.`,
      openBox: `${who} abriu uma caixa (tirou ${p.value}).`,
      searchTent: `${who} revistou uma barraca (tirou ${p.value}${p.value === 3 ? ": um zumbi!" : ""}).`,
      discard: `${who} descartou ${card}.`,
      gave: `${who} deu ${card} para ${name(String(p.to))} (+1 ponto de ajuda).`,
      accepted: `${who} aceitou ${offer[String(p.type)] ?? p.type}.`,
      declined: `${who} recusou ${offer[String(p.type)] ?? p.type}.`,
      passedZombie: `${who} passou por um zumbi sem se ferir.`,
      park: `${who} deixou ${card} para trás.`,
      left: `${who} saiu da partida.`,
      gameOver: p.winner ? `Fim de jogo! ${name(String(p.winner))} venceu.` : "Fim de jogo! Ninguém sobreviveu.",
    })[k] ?? null;
  },
};

export function describe(e: LogEntry, name: Names): string {
  const p = e.params;
  const who = p.player ? name(String(p.player)) : "";
  const card = p.card ? cardName(String(p.card)) : "";
  return LOG[lang](e.key, p, who, card, name) ?? e.key;
}
