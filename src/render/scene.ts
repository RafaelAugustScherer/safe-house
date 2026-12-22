import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { BOXES, COLUMNS, RED_TENT, ROWS, SAFE, TENTS, cell, parse, type Cell, type Position } from "../engine/board";
import { def } from "../engine/cards";
import type { GameState, LogEntry, PlayerColor, Threat } from "../engine/types";
import { texture } from "./assets";
import { DiceThrow } from "./dice";
import { PhysicsDice } from "./physicsDice";
import { OPEN_LID, campTentModel, crateModel, jitter, redTentModel, setInkResolution } from "./props";
import { after, confetti, gunshot, setGlow, setOpacity, slash, vehicleModel, type Tween } from "./fx";

const TILE = 1;
const GAP = 0.06;
export const COLOR_HEX: Record<PlayerColor, number> = {
  red: 0xe53935, blue: 0x1e88e5, green: 0x43a047, yellow: 0xfdd835, purple: 0x8e24aa,
};

export type HighlightKind = "move" | "drive" | "column" | "target";

/** World position of a board space (or the Safe House). */
export function worldOf(pos: Position): THREE.Vector3 {
  if (pos === SAFE) return new THREE.Vector3(0, 0, -(ROWS / 2 + 1.6) * TILE);
  const { col, row } = parse(pos);
  return new THREE.Vector3((col - (COLUMNS.length - 1) / 2) * TILE, 0, -(row - ROWS / 2) * TILE);
}

/** Boxes and tents sit towards the back of their space, leaving room in front for a piece. */
const PROP_BACK = 0.17;
const PIECE_FRONT = 0.31;
const hasProp = (pos: Position) => BOXES.includes(pos) || TENTS.includes(pos);

/** Where a piece stands on a space: the middle, or in front of its box or tent. */
function standOf(pos: Position): THREE.Vector3 {
  const v = worldOf(pos);
  if (hasProp(pos)) v.z += PIECE_FRONT;
  return v;
}

/** Hop height that clears a crate; tents are walked through, in by the door. */
const OVER_CRATE = 0.7;
const crossesCrate = (from: THREE.Vector3, to: THREE.Vector3) =>
  BOXES.some((b) => {
    const c = worldOf(b);
    return Math.abs(from.x - c.x) < 0.5 && Math.abs(to.x - c.x) < 0.5 && from.z > c.z && to.z < c.z - PROP_BACK;
  });

/** How far (world z) the camera may drift toward the active piece while following it. */
const FOLLOW_MIN_Z = -2.2;
const FOLLOW_MAX_Z = 1.2;

/** A flat picture that turns to face the camera, with a 3D placeholder until the art loads. */
class Standee extends THREE.Group {
  private plane: THREE.Mesh | null = null;
  constructor(path: string, width: number, height: number, public placeholder: THREE.Object3D) {
    super();
    this.add(placeholder);
    texture(path).then((t) => {
      if (!t) return;
      const mat = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide });
      this.plane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
      this.plane.position.y = height / 2;
      this.plane.castShadow = true;
      this.remove(placeholder);
      this.add(this.plane);
    });
  }
  /** Replaces the picture (e.g. closed crate → open crate) when that file exists. */
  swap(path: string) {
    texture(path).then((t) => {
      const mat = this.plane?.material as THREE.MeshStandardMaterial | undefined;
      if (t && mat) {
        mat.map = t;
        mat.needsUpdate = true;
      }
    });
  }
  face(camera: THREE.Camera) {
    if (!this.plane) return;
    const p = new THREE.Vector3();
    this.getWorldPosition(p);
    this.plane.rotation.y = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
  }
}

function survivorPlaceholder(color: PlayerColor) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: COLOR_HEX[color], roughness: 0.4 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.1, 24), mat);
  base.position.y = 0.05;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.17, 0.5, 20), mat);
  body.position.y = 0.35;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), mat);
  head.position.y = 0.7;
  for (const m of [base, body, head]) m.castShadow = true;
  g.add(base, body, head);
  return g;
}

function zombiePlaceholder(scale = 1) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x2f3b2a, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.15 * scale, 0.35 * scale, 4, 12), mat);
  body.position.y = 0.35 * scale;
  body.rotation.z = 0.15;
  const eyes = new THREE.Mesh(
    new THREE.BoxGeometry(0.16 * scale, 0.03, 0.02),
    new THREE.MeshBasicMaterial({ color: 0xff3b2f }),
  );
  eyes.position.set(0, 0.55 * scale, 0.14 * scale);
  body.castShadow = true;
  g.add(body, eyes);
  return g;
}

function hordePlaceholder() {
  const g = new THREE.Group();
  const offsets = [[0, 0], [0.22, 0.12], [-0.22, 0.1], [0.12, -0.2], [-0.14, -0.18]];
  for (const [x, z] of offsets) {
    const z1 = zombiePlaceholder(0.8);
    z1.position.set(x, 0, z);
    z1.rotation.y = Math.random() * Math.PI;
    g.add(z1);
  }
  return g;
}

interface Mover {
  obj: THREE.Object3D;
  target: THREE.Vector3;
  dying?: boolean;
  /** Spaces still to hop through, oldest first. */
  path?: THREE.Vector3[];
  hop?: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; height: number } | null;
  /** "hop" for survivors, "shamble" (slower, lower) for hordes, "drive" while in a vehicle. */
  gait?: "hop" | "shamble" | "drive";
  /** Hold still (no new hops) until this many seconds have passed, e.g. while dying. */
  hold?: number;
  /** Seconds since the piece landed, for the squash on landing. */
  landed?: number;
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);



export class BoardScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private tiles = new Map<string, THREE.Mesh>();
  private survivors = new Map<string, Mover>();
  private zombies = new Map<Cell, Mover>();
  private hordes: Mover[] = [];
  private boxes = new Map<Cell, THREE.Group>();
  private props: THREE.Group[] = [];
  private standees: Standee[] = [];
  private highlights: THREE.Mesh[] = [];
  private highlightCells: Position[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private clock = new THREE.Clock();
  private frame = 0;
  private tweens: Tween[] = [];
  private dice: DiceThrow | null = null;
  private physics!: PhysicsDice;
  /** Last few log entries already animated, to find the new ones. */
  private logTail: string[] | null = null;
  private prevThreat: Threat | null = null;
  private prevTurn: string | null = null;
  private vehicle: { driver: string; key: string; obj: THREE.Group } | null = null;
  /** Camera follow: piece to keep in view, and when the player last moved the camera. */
  private follow: string | null = null;
  private userCameraAt = -Infinity;
  private dragging = false;
  onCellClick: (pos: Position) => void = () => {};

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    this.camera.position.set(0, 14, 12.5);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, -0.2);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.42;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 26;
    this.controls.update();
    this.controls.addEventListener("start", () => (this.dragging = true));
    this.controls.addEventListener("end", () => {
      this.dragging = false;
      this.userCameraAt = this.clock.elapsedTime;
    });

    this.buildWorld();
    this.physics = new PhysicsDice(this.scene);
    // Capture phase on the container, so grabbing the dice wins over orbiting the camera
    container.addEventListener("pointerdown", this.onDiceDown, { capture: true });
    window.addEventListener("pointermove", this.onDiceMove);
    window.addEventListener("pointerup", this.onDiceUp);
    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("resize", this.resize);
    this.resize();
    this.loop();
  }

  private buildWorld() {
    const s = this.scene;
    s.background = new THREE.Color(0x0d1117);
    s.fog = new THREE.Fog(0x0d1117, 22, 48);
    texture("board/backdrop.png").then((t) => t && (s.background = t));

    s.add(new THREE.HemisphereLight(0x9fb4d8, 0x1a1410, 0.9));
    const moon = new THREE.DirectionalLight(0xdfe8ff, 1.6);
    moon.position.set(-6, 14, 6);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    moon.shadow.normalBias = 0.03;
    Object.assign(moon.shadow.camera, { left: -10, right: 10, top: 12, bottom: -12 });
    s.add(moon);
    const glow = new THREE.PointLight(0xffb060, 16, 9);
    glow.position.copy(worldOf(SAFE)).add(new THREE.Vector3(0, 2.6, 1.6));
    s.add(glow);

    // Table
    const table = new THREE.Mesh(
      new THREE.BoxGeometry(COLUMNS.length + 3, 0.4, ROWS + 6),
      new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 0.9 }),
    );
    table.position.set(0, -0.25, -1.1);
    table.receiveShadow = true;
    s.add(table);

    // Board spaces (start line is row 0)
    const tileGeo = new THREE.BoxGeometry(TILE - GAP, 0.08, TILE - GAP);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x5a5446, roughness: 0.95 });
    const startMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3f, roughness: 0.95 });
    texture("board/ground.png").then((t) => {
      if (!t) return;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      baseMat.map = t;
      baseMat.color.set(0xffffff);
      baseMat.needsUpdate = true;
    });
    for (let row = 0; row <= ROWS; row++)
      for (let col = 0; col < COLUMNS.length; col++) {
        const c = cell(col, row);
        const m = new THREE.Mesh(tileGeo, row === 0 ? startMat : baseMat);
        m.position.copy(worldOf(c)).setY(-0.04);
        m.receiveShadow = true;
        m.userData.pos = c;
        s.add(m);
        this.tiles.set(c, m);
      }

    // Start line art (a strip across row 0), drawn over the plain tiles when it exists
    texture("board/start-line.png").then((t) => {
      if (!t) return;
      const strip = new THREE.Mesh(
        new THREE.PlaneGeometry(COLUMNS.length * TILE, TILE),
        new THREE.MeshStandardMaterial({ map: t, transparent: true }),
      );
      strip.rotation.x = -Math.PI / 2;
      strip.position.copy(worldOf(cell(4, 0))).setY(0.005);
      strip.receiveShadow = true;
      s.add(strip);
    });

    // Column letters along the start line
    for (let col = 0; col < COLUMNS.length; col++) {
      const label = this.textSprite(COLUMNS[col], "#cfc8b4");
      label.position.copy(worldOf(cell(col, 0))).add(new THREE.Vector3(0, 0.02, 0.75));
      s.add(label);
    }

    // Row numbers on both sides (1 at the bottom, 12 next to the Safe House)
    for (let row = 1; row <= ROWS; row++)
      for (const side of [-1, 1]) {
        const label = this.textSprite(String(row), "#cfc8b4");
        const edge = side < 0 ? cell(0, row) : cell(COLUMNS.length - 1, row);
        label.position.copy(worldOf(edge)).add(new THREE.Vector3(side * 0.85, 0.02, 0));
        s.add(label);
      }

    // Safe House
    const house = new THREE.Group();
    const houseBody = new THREE.Mesh(
      new THREE.BoxGeometry(COLUMNS.length * TILE, 1.4, 1.6),
      new THREE.MeshStandardMaterial({ color: 0x3f6b3a, roughness: 0.8 }),
    );
    houseBody.position.y = 0.7;
    houseBody.castShadow = houseBody.receiveShadow = true;
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(COLUMNS.length * TILE + 0.3, 0.15, 1.9),
      new THREE.MeshStandardMaterial({ color: 0x23301f }),
    );
    roof.position.y = 1.45;
    house.add(houseBody, roof);
    const sign = this.textSprite("SAFE HOUSE", "#ffffff", 0.6);
    sign.rotation.x = 0;
    sign.position.set(0, 0.8, 0.82);
    house.add(sign);
    house.position.copy(worldOf(SAFE));
    house.userData.pos = SAFE;
    houseBody.userData.pos = SAFE;
    // With art, the Safe House is a standing cut-out (transparent background) like the
    // other pieces: it replaces the placeholder block and casts its own shadow.
    texture("board/safe-house.png").then((t) => {
      if (!t) return;
      const img = t.image as { width: number; height: number };
      const width = COLUMNS.length * TILE + 3; // the house fills about 60% of the image width
      const height = (width * img.height) / img.width;
      const art = new THREE.Mesh(
        new THREE.PlaneGeometry(width, height),
        new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }),
      );
      art.position.set(0, height / 2, 0);
      art.castShadow = true;
      art.userData.pos = SAFE;
      house.clear();
      house.add(art);
    });
    s.add(house);

    // Boxes and tents: real 3D props in the comic style
    const place = (prop: THREE.Group, pos: Cell, turn: number) => {
      prop.position.copy(worldOf(pos));
      prop.position.z -= PROP_BACK;
      prop.rotation.y = turn;
      prop.traverse((o) => (o.userData.pos = pos));
      s.add(prop);
      this.props.push(prop);
    };
    for (const b of BOXES) {
      const crate = crateModel();
      place(crate, b, jitter(b, 0.3));
      this.boxes.set(b, crate);
    }
    for (const t of TENTS) {
      if (t === RED_TENT) place(redTentModel(), t, 0);
      else place(campTentModel(), t, jitter(t, 0.2));
    }
  }

  private textSprite(text: string, color: string, height = 0.32) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    ctx.font = "bold 64px system-ui, sans-serif";
    canvas.width = Math.ceil(ctx.measureText(text).width) + 24;
    canvas.height = 84;
    ctx.font = "bold 64px system-ui, sans-serif";
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.fillText(text, 12, 44);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry((height * canvas.width) / canvas.height, height),
      new THREE.MeshBasicMaterial({ map: t, transparent: true }),
    );
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  /** Brings the 3D pieces in line with the game state. */
  update(s: GameState) {
    const events = this.newEvents(s.log);
    const hitDelay = new Map<string, number>(); // board cell → seconds until the attack lands
    const respawning = new Set<string>();
    const holdFor = new Map<string, number>(); // player → seconds to wait before moving
    for (const e of events) {
      const pid = String(e.params?.player ?? "");
      switch (e.key) {
        case "zombieKilled":
        case "hordeKilled":
        case "meleeMiss":
        case "hordeWins": {
          const hit = e.key.endsWith("Killed");
          const t = this.attack(pid, String(e.params?.card ?? ""), this.prevThreat, hit);
          if (this.prevThreat) hitDelay.set(this.prevThreat.cell, t);
          if (!hit) holdFor.set(pid, t + 0.3);
          break;
        }
        case "respawn":
          respawning.add(pid);
          break;
        case "infected":
        case "infectionWarning":
          this.pulse(pid, 0x4caf50);
          break;
        case "safe":
          this.celebrate(pid);
          break;
        case "gameOver":
          this.tweens.push(after(1.2, () => this.tweens.push(confetti(this.scene, worldOf(SAFE).add(new THREE.Vector3(0, 1, 1.4)), 160))));
          break;
      }
    }

    // Survivors (spread out when several share a space)
    const byPos = new Map<string, string[]>();
    for (const id of s.order) {
      const p = s.players[id];
      if (!p.pos || p.status === "dead") continue;
      byPos.set(p.pos, [...(byPos.get(p.pos) ?? []), id]);
    }
    const seen = new Set<string>();
    for (const [pos, ids] of byPos) {
      ids.forEach((id, i) => {
        const p = s.players[id];
        let m = this.survivors.get(id);
        if (!m) {
          const idx = s.order.indexOf(id) + 1;
          const st = new Standee(`pieces/survivor-${idx}.png`, 0.55, 0.82, survivorPlaceholder(p.color));
          st.position.copy(standOf(pos as Position));
          this.scene.add(st);
          this.standees.push(st);
          m = { obj: st, target: st.position.clone(), gait: "hop" };
          this.survivors.set(id, m);
        }
        if (holdFor.has(id)) m.hold = Math.max(m.hold ?? 0, holdFor.get(id)!);
        const spread = ids.length > 1 ? 0.22 : 0;
        const angle = (i / ids.length) * Math.PI * 2;
        const safeSpread = pos === SAFE ? new THREE.Vector3((s.order.indexOf(id) - 2) * 0.9, 0, 1.2) : new THREE.Vector3();
        // In front of a box or tent there is only room for a row, not a ring
        const row = (i - (ids.length - 1) / 2) * Math.min(0.32, 0.8 / Math.max(ids.length - 1, 1));
        const offset = hasProp(pos as Position)
          ? new THREE.Vector3(row, 0, i * 0.03)
          : new THREE.Vector3(Math.cos(angle) * spread, 0, Math.sin(angle) * spread);
        const target = standOf(pos as Position)
          .add(offset)
          .add(safeSpread);
        if (respawning.has(id)) this.respawn(m, target);
        else this.moveTo(m, target);
        seen.add(id);
      });
    }
    for (const [id, m] of this.survivors)
      if (!seen.has(id)) {
        // Killed for good: falls over in a red flash after the attack plays out
        this.survivors.delete(id);
        const obj = m.obj;
        this.tweens.push(after(holdFor.get(id) ?? 0, () => {
          setGlow(obj, 0xff1a1a, 1);
          this.fallOver(obj);
        }));
      }

    // Zombies
    for (const z of s.zombies)
      if (!this.zombies.has(z)) {
        const st = new Standee("pieces/zombie.png", 0.6, 0.9, zombiePlaceholder());
        st.position.copy(worldOf(z));
        st.rotation.y = Math.random() * 0.6 - 0.3;
        this.scene.add(st);
        this.standees.push(st);
        this.zombies.set(z, { obj: st, target: st.position.clone() });
        this.rise(st);
      }
    for (const [c, m] of this.zombies)
      if (!s.zombies.includes(c)) {
        m.dying = true;
        this.zombies.delete(c);
        const obj = m.obj;
        this.tweens.push(after(hitDelay.get(c) ?? 0, () => this.fallOver(obj)));
      }

    // Hordes: match each position to the nearest existing piece
    const remaining = [...this.hordes];
    const next: Mover[] = [];
    for (const h of s.hordes) {
      const target = standOf(h);
      remaining.sort((a, b) => a.target.distanceTo(target) - b.target.distanceTo(target));
      let m = remaining.shift();
      if (!m) {
        const st = new Standee("pieces/horde.png", 1, 1, hordePlaceholder());
        st.position.copy(target);
        this.scene.add(st);
        this.standees.push(st);
        m = { obj: st, target, gait: "shamble" };
        this.rise(st);
      }
      this.moveTo(m, target);
      next.push(m);
    }
    for (const m of remaining) {
      m.dying = true;
      const cellHit = [...hitDelay.keys()].find((c) => standOf(c as Position).distanceTo(m.target) < 0.1);
      this.tweens.push(after(cellHit ? hitDelay.get(cellHit)! : 0, () => this.fallOver(m.obj)));
    }
    this.hordes = next;

    // Opened boxes pop their lid and darken (only animate boxes opened while watching)
    const firstUpdate = !this.seenState;
    this.seenState = true;
    for (const [c, st] of this.boxes)
      if (s.openedBoxes.includes(c) && !st.userData.opened) {
        st.userData.opened = true;
        this.openBox(st, firstUpdate);
      }

    this.syncVehicle(s);

    // Camera: keep the player whose turn it is in view
    const turnId = s.status === "playing" ? s.turn.playerId : null;
    if (turnId !== this.prevTurn) this.userCameraAt = -Infinity; // a new turn re-centres
    this.prevTurn = turnId;
    this.follow = turnId;
    this.prevThreat = s.turn.threats?.[0] ?? null;
  }

  /** Log entries added since the last update (the log is capped, so match on its tail). */
  private newEvents(log: LogEntry[] = []): LogEntry[] {
    const sig = log.map((e) => JSON.stringify(e));
    const prev = this.logTail;
    this.logTail = sig.slice(-5);
    if (!prev) return []; // first update: nothing to replay
    if (!prev.length) return log;
    for (let i = sig.length - 1; i >= prev.length - 1; i--) {
      let ok = true;
      for (let j = 0; j < prev.length && ok; j++) ok = sig[i - (prev.length - 1) + j] === prev[j];
      if (ok) return log.slice(i + 1);
    }
    return log.slice(-3); // lost track (e.g. long disconnect): only the latest few
  }

  /**
   * Plays an attack from `playerId` at the threat. Guns fire (burst for the AK-47,
   * spread for the shotgun); melee weapons lunge and swipe, the chainsaw shakes.
   * On a miss, the zombie or horde lunges back. Returns seconds until the blow lands.
   */
  private attack(playerId: string, card: string, threat: Threat | null, hit: boolean): number {
    const m = this.survivors.get(playerId);
    if (!m || !threat) return 0;
    const me = m.obj;
    const home = m.target.clone();
    let targetPos = standOf(threat.cell as Position);
    const key = card.split("#")[0];
    let firearm = false;
    try {
      firearm = def(card).kind === "weapon" && (def(card) as { firearm?: boolean }).firearm === true;
    } catch {
      /* unknown card: treat as melee */
    }
    // A zombie found inside a tent pops out next to the survivor
    let tentZombie: THREE.Object3D | null = null;
    if (threat.kind === "tentZombie") {
      targetPos = home.clone().add(new THREE.Vector3(0.45, 0, 0.03));
      tentZombie = new Standee("pieces/zombie.png", 0.6, 0.9, zombiePlaceholder());
      tentZombie.position.copy(targetPos);
      this.scene.add(tentZombie);
      this.standees.push(tentZombie as Standee);
      this.rise(tentZombie);
    }
    const lead = tentZombie ? 0.6 : 0;
    const dir = targetPos.clone().sub(home).setY(0);
    const dist = dir.length();
    dir.normalize();
    let land: number;
    if (firearm) {
      const shots = key === "ak47" ? 3 : key === "glock" ? 2 : 1;
      for (let i = 0; i < shots; i++)
        this.tweens.push(after(lead + 0.25 + i * 0.12, () => {
          this.tweens.push(gunshot(this.scene, me.position, hit ? targetPos : targetPos.clone().add(new THREE.Vector3(0.4, 0, 0.2)), key === "shotgun"));
          // Recoil: a quick nudge backwards
          me.position.addScaledVector(dir, -0.06);
        }));
      land = lead + 0.25 + (shots - 1) * 0.12 + 0.05;
    } else {
      // Lunge towards the target and back
      const reach = Math.max(0, Math.min(dist - 0.35, 0.5));
      let t = 0;
      const chainsaw = key === "chainsaw";
      const dur = chainsaw ? 0.9 : 0.5;
      this.tweens.push(after(lead, () =>
        this.tweens.push((dt) => {
          t += dt;
          const k = Math.min(t / dur, 1);
          const out = k < 0.3 ? k / 0.3 : k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
          me.position.copy(home).addScaledVector(dir, reach * out);
          if (chainsaw && k > 0.3 && k < 0.7) me.position.x += Math.sin(t * 120) * 0.025;
          me.rotation.z = -Math.sin(out * Math.PI) * 0.25;
          if (k < 1) return true;
          me.rotation.z = 0;
          return false;
        }),
      ));
      land = lead + dur * 0.3;
      const swipes = chainsaw ? 3 : 1;
      for (let i = 0; i < swipes; i++) this.tweens.push(after(land + i * 0.13, () => this.tweens.push(slash(this.scene, targetPos, !hit))));
    }
    // Whoever loses the fight flashes red
    if (hit) {
      if (tentZombie) {
        const z = tentZombie;
        this.tweens.push(after(land, () => this.fallOver(z)));
      }
    } else {
      // Missed: the zombie (or horde) lunges back at the survivor
      const attacker = tentZombie ?? this.objAt(threat);
      if (attacker) {
        const from = attacker.position.clone();
        let t = 0;
        this.tweens.push(after(land + 0.25, () =>
          this.tweens.push((dt) => {
            t += dt;
            const k = Math.min(t / 0.45, 1);
            attacker.position.lerpVectors(from, home, Math.sin(k * Math.PI) * 0.55);
            if (k < 1) return true;
            if (tentZombie) this.fallOver(tentZombie); // it goes back into the tent
            return false;
          }),
        ));
      }
      this.tweens.push(after(land + 0.45, () => this.pulse(playerId, 0xff1a1a)));
      land += 0.7;
    }
    return land;
  }

  /** The zombie or horde standing at a threat's cell. */
  private objAt(threat: Threat): THREE.Object3D | null {
    if (threat.kind === "zombie") return this.zombies.get(threat.cell)?.obj ?? null;
    const p = standOf(threat.cell as Position);
    return this.hordes.find((h) => h.target.distanceTo(p) < 0.1)?.obj ?? null;
  }

  /** Flashes a survivor in a colour (green = infected, red = hurt). */
  private pulse(playerId: string, color: number) {
    const m = this.survivors.get(playerId);
    if (!m) return;
    let t = 0;
    this.tweens.push((dt) => {
      t += dt;
      const k = Math.min(t / 1.2, 1);
      setGlow(m.obj, color, Math.abs(Math.sin(k * Math.PI * 3)) * 0.9 * (1 - k));
      return k < 1;
    });
  }

  /** Killed before anyone is safe: falls over, then climbs back up at the start line. */
  private respawn(m: Mover, target: THREE.Vector3) {
    m.path = [];
    m.hop = null;
    m.target = target;
    const obj = m.obj;
    const wait = m.hold ?? 0;
    m.hold = wait + 2.4;
    this.tweens.push(after(wait, () => {
      setGlow(obj, 0xff1a1a, 1);
      let t = 0;
      this.tweens.push((dt) => {
        t += dt;
        const k = Math.min(t / 1.2, 1);
        obj.rotation.x = -Math.min(k / 0.35, 1) * (Math.PI / 2) * 0.95;
        if (k > 0.5) setOpacity(obj, 1 - (k - 0.5) / 0.5);
        if (k < 1) return true;
        obj.rotation.x = 0;
        setGlow(obj, 0xff1a1a, 0);
        setOpacity(obj, 1);
        obj.position.copy(target);
        this.rise(obj);
        return false;
      });
    }));
  }

  /** Reaching the Safe House: once the piece arrives it jumps and spins in a burst of confetti. */
  private celebrate(playerId: string) {
    const m = this.survivors.get(playerId);
    if (!m) return;
    let waited = 0;
    let t = -1;
    this.tweens.push((dt) => {
      if (t < 0) {
        waited += dt;
        if ((m.hop || m.path?.length) && waited < 6) return true; // still on the way
        t = 0;
        this.tweens.push(confetti(this.scene, m.obj.position.clone()));
        const glow = new THREE.PointLight(0xfff1c0, 0, 4);
        glow.position.copy(m.obj.position).setY(1);
        this.scene.add(glow);
        let g = 0;
        this.tweens.push((d) => {
          g += d;
          glow.intensity = Math.sin(Math.min(g / 1.2, 1) * Math.PI) * 25;
          if (g < 1.2) return true;
          this.scene.remove(glow);
          return false;
        });
      }
      t += dt;
      const k = Math.min(t / 0.8, 1);
      m.obj.position.y = Math.sin(k * Math.PI) * 0.7;
      m.obj.rotation.y = k * Math.PI * 2;
      if (k < 1) return true;
      m.obj.position.y = 0;
      m.obj.rotation.y = 0;
      return false;
    });
  }

  /** Shows the vehicle under the driver while they drive, and drives it off when parked. */
  private syncVehicle(s: GameState) {
    const v = s.turn?.vehicle;
    const driver = v ? s.turn.playerId : null;
    const key = v ? v.card.split("#")[0] : null;
    if (this.vehicle && (this.vehicle.driver !== driver || this.vehicle.key !== key)) {
      // Parked (or arrived): wait for the last move, then it fades away
      const old = this.vehicle;
      const m = this.survivors.get(old.driver);
      this.vehicle = null;
      let waited = 0;
      let t = -1;
      this.tweens.push((dt) => {
        if (t < 0) {
          waited += dt;
          if (m && (m.hop || m.path?.length) && waited < 6) return true;
          const p = new THREE.Vector3();
          old.obj.getWorldPosition(p);
          old.obj.removeFromParent();
          old.obj.position.copy(p);
          this.scene.add(old.obj);
          if (m) m.gait = "hop";
          t = 0;
        }
        t += dt;
        const k = Math.min(t / 0.8, 1);
        setOpacity(old.obj, 1 - k);
        if (k < 1) return true;
        this.scene.remove(old.obj);
        return false;
      });
    }
    if (v && driver && key && !this.vehicle) {
      const m = this.survivors.get(driver);
      if (!m) return;
      const obj = vehicleModel(key);
      // Found at a box: park it sideways, since the box takes up the back of the space
      const at = s.players[driver].pos;
      if (at && hasProp(at)) obj.rotation.y = Math.PI / 2;
      m.obj.add(obj);
      m.gait = "drive";
      this.vehicle = { driver, key, obj };
      // Pops in with a little engine shudder
      let t = 0;
      this.tweens.push((dt) => {
        t += dt;
        const k = Math.min(t / 0.5, 1);
        obj.scale.setScalar(k < 1 ? 1 - Math.cos(k * Math.PI * 2.5) * (1 - k) * 0.5 : 1);
        return k < 1;
      });
    }
  }

  private seenState = false;

  /** Queues a hop to `target` unless the piece is already there or heading there. */
  private moveTo(m: Mover, target: THREE.Vector3) {
    m.target = target;
    m.path ??= [];
    const last = m.path.at(-1) ?? m.hop?.to ?? m.obj.position;
    if (last.distanceTo(target) > 0.01) m.path.push(target.clone());
  }

  /** Advances a piece along its queued hops. */
  private stepMover(m: Mover, dt: number) {
    if (m.hold && m.hold > 0) {
      m.hold -= dt;
      return;
    }
    if (!m.hop && m.path?.length) {
      const to = m.path.shift()!;
      const from = m.obj.position.clone().setY(0);
      const dist = from.distanceTo(to);
      const shamble = m.gait === "shamble";
      const drive = m.gait === "drive";
      // Catch up faster when several moves are queued (e.g. after a reconnect)
      const hurry = m.path.length > 2 ? 0.5 : 1;
      m.hop = {
        from, to, t: 0,
        dur: (shamble ? 0.55 : drive ? 0.35 : 0.3) * hurry + Math.min(dist, 6) * (shamble ? 0.12 : 0.07),
        height: shamble ? 0.08 : drive ? 0 : crossesCrate(from, to) ? OVER_CRATE : 0.22 + Math.min(dist, 4) * 0.05,
      };
      // Vehicles turn to face where they are going
      if (drive && this.vehicle && m.obj.children.includes(this.vehicle.obj) && dist > 0.01)
        this.vehicle.obj.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
    }
    const h = m.hop;
    if (h) {
      h.t = Math.min(h.t + dt / h.dur, 1);
      const e = easeInOut(h.t);
      m.obj.position.lerpVectors(h.from, h.to, e);
      m.obj.position.y = m.gait === "drive" ? Math.abs(Math.sin(h.t * Math.PI * 6)) * 0.02 : Math.sin(h.t * Math.PI) * h.height;
      if (m.gait === "drive" && this.vehicle)
        this.vehicle.obj.traverse((o) => o.name === "wheel" && (o.rotation.x += dt * 20));
      if (m.gait === "shamble") m.obj.rotation.z = Math.sin(h.t * Math.PI * 2) * 0.12;
      if (h.t >= 1) {
        m.hop = null;
        m.landed = m.gait === "drive" ? undefined : 0;
        m.obj.rotation.z = 0;
      }
    }
    // Squash on landing, then spring back
    if (m.landed !== undefined) {
      m.landed += dt;
      const s = Math.exp(-m.landed * 10) * Math.sin(m.landed * 30) * 0.12;
      m.obj.scale.set(1 + s * 0.5, 1 - s, 1 + s * 0.5);
      if (m.landed > 0.6) {
        m.landed = undefined;
        m.obj.scale.setScalar(1);
      }
    }
  }

  /** New zombies climb up out of the ground. */
  private rise(obj: THREE.Object3D) {
    let t = 0;
    obj.scale.set(1, 0.01, 1);
    obj.position.y = -0.3;
    this.tweens.push((dt) => {
      t = Math.min(t + dt / 0.6, 1);
      const e = 1 - (1 - t) ** 3;
      obj.scale.set(1, Math.max(e, 0.01), 1);
      obj.position.y = -0.3 * (1 - e);
      obj.rotation.z = Math.sin(t * Math.PI * 3) * 0.15 * (1 - t);
      return t < 1;
    });
  }

  /** A killed zombie (or horde) jolts, tips over backwards, then sinks and fades away. */
  private fallOver(obj: THREE.Object3D) {
    let t = 0;
    const dir = Math.random() < 0.5 ? -1 : 1;
    const startX = obj.position.x;
    this.tweens.push((dt) => {
      t += dt;
      if (t < 0.15) obj.position.x = startX + Math.sin(t * 90) * 0.04; // hit jolt
      else if (t < 0.6) {
        const k = (t - 0.15) / 0.45;
        obj.position.x = startX;
        obj.rotation.x = -(k * k) * (Math.PI / 2) * 0.95;
        obj.rotation.z = dir * k * 0.25;
      } else if (t < 0.75) obj.position.y = Math.sin(((t - 0.6) / 0.15) * Math.PI) * 0.04; // thud
      else if (t < 2.2) {
        const k = (t - 1.2) / 1;
        if (k > 0) {
          setOpacity(obj, 1 - k);
          obj.position.y = -k * 0.15;
        }
      } else {
        this.scene.remove(obj);
        this.standees = this.standees.filter((st) => st !== obj);
        return false;
      }
      return true;
    });
  }

  /** Crate lid pops up, flips over and lands leaning against the crate's side. */
  private openBox(crate: THREE.Group, instant: boolean) {
    const lid = crate.getObjectByName("lid");
    if (!lid) return;
    const startY = lid.position.y;
    const rest = () => {
      lid.position.set(OPEN_LID.x, OPEN_LID.y, 0);
      lid.rotation.set(0, 0, OPEN_LID.rotZ);
    };
    if (instant) return rest();
    let t = 0;
    this.tweens.push((dt) => {
      t += dt;
      // Anticipation squash, then pop
      const sq = t < 0.15 ? Math.sin((t / 0.15) * Math.PI) * 0.15 : Math.exp(-(t - 0.15) * 8) * Math.sin((t - 0.15) * 25) * 0.1;
      crate.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
      if (t > 0.15) {
        const k = easeInOut(Math.min((t - 0.15) / 0.6, 1));
        lid.position.set(k * OPEN_LID.x, startY + (OPEN_LID.y - startY) * k + Math.sin(k * Math.PI) * 0.45, 0);
        lid.rotation.z = k * (OPEN_LID.rotZ - Math.PI * 2);
      }
      if (t > 0.9) {
        crate.scale.setScalar(1);
        rest();
        return false;
      }
      return true;
    });
  }

  /** Throws 3D dice onto the table next to `pos` (or the board centre), landing on `values`. */
  rollDice(values: number[], pos: Position | null) {
    this.dice?.clear();
    this.physics.clear();
    const at = pos ? worldOf(pos) : new THREE.Vector3();
    if (pos === SAFE) at.z += 1.6;
    at.x += at.x > 0 ? -0.8 : 0.8; // beside the piece, toward the middle of the board
    const toCam = this.camera.position.clone().sub(at);
    const d = new DiceThrow(values, at, toCam);
    this.scene.add(d.group);
    this.dice = d;
    this.tweens.push((dt) => {
      d.tick(dt);
      if (d.done) this.scene.remove(d.group);
      if (this.dice === d && d.done) this.dice = null;
      return !d.done;
    });
  }

  setHighlights(cells: Position[], kind: HighlightKind) {
    for (const h of this.highlights) this.scene.remove(h);
    this.highlights = [];
    this.highlightCells = cells;
    const color = { move: 0x4caf50, drive: 0x29b6f6, column: 0xffc107, target: 0xff7043 }[kind];
    for (const c of cells) {
      const geo = c === SAFE ? new THREE.PlaneGeometry(COLUMNS.length * TILE, 0.6) : new THREE.PlaneGeometry(TILE * 0.92, TILE * 0.92);
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.copy(worldOf(c)).setY(0.02);
      if (c === SAFE) m.position.z += 1.1;
      m.userData.pos = c;
      this.scene.add(m);
      this.highlights.push(m);
    }
  }

  /** Screen position (CSS pixels) of a board space, for tests. */
  screenOf(pos: Position) {
    const v = worldOf(pos).project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  /** Where the pointer meets the table. */
  private tablePoint(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
  }
  private onDiceDown = (e: PointerEvent) => {
    if (!this.physics.waiting) return;
    const p = this.tablePoint(e);
    if (!p || !this.physics.isNear(p)) return;
    e.stopPropagation();
    this.controls.enabled = false;
    this.physics.grab(p);
  };
  private onDiceMove = (e: PointerEvent) => {
    if (!this.physics.grabbed) return;
    const p = this.tablePoint(e);
    if (p) this.physics.moveGrab(p);
  };
  private onDiceUp = () => {
    if (!this.physics.grabbed) return;
    this.physics.release();
    this.controls.enabled = true;
    this.downAt = { x: -999, y: -999 }; // not a click on the board
  };

  /** Where dice are thrown: the middle of the current view, kept on the board. */
  private diceCenter() {
    const c = this.controls.target.clone().setY(0);
    const half = (COLUMNS.length - 1) / 2 - 1.2;
    c.x = Math.max(-half, Math.min(half, c.x));
    c.z = Math.max(-(ROWS / 2) + 1.5, Math.min(ROWS / 2 - 1.5, c.z));
    return c;
  }

  /**
   * Hands the local player `count` physics dice to throw (drag and let go, or throwDice()).
   * `onDone` gets the faces that landed up and the recorded throw.
   */
  holdDice(count: number, onDone: (values: number[], replay: string) => void) {
    this.dice?.clear();
    this.follow = null; // keep the camera still while throwing
    this.physics.hold(count, this.diceCenter(), this.camera.position, onDone);
  }

  /** Throws held dice toward the middle of the ring. */
  throwDice() {
    this.physics.autoThrow();
  }

  /** Puts held dice away without throwing. */
  cancelDice() {
    if (this.physics.waiting) this.physics.clear();
  }

  get diceWaiting() {
    return this.physics.waiting;
  }

  /** Plays other players' recorded throws one after another, then calls `onEnd`. */
  playThrows(replays: string[], onEnd: () => void) {
    const [first, ...rest] = replays;
    if (!first) return onEnd();
    this.dice?.clear();
    this.physics.play(first, this.diceCenter(), () => (rest.length ? setTimeout(() => this.playThrows(rest, onEnd), 500) : onEnd()));
  }

  private downAt = { x: 0, y: 0 };
  private onPointerDown = (e: PointerEvent) => {
    this.downAt = { x: e.clientX, y: e.clientY };
  };
  private onPointerUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 6) return; // was a drag
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([...this.highlights, ...this.tiles.values(), ...this.props], true);
    for (const h of hits) {
      const pos = h.object.userData.pos as Position | undefined;
      if (pos && this.highlightCells.includes(pos)) return this.onCellClick(pos);
    }
  };

  private resize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    setInkResolution(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const t = this.clock.elapsedTime;
    for (const m of [...this.survivors.values(), ...this.hordes]) this.stepMover(m, dt);
    // Tweens may start new tweens while running, so collect those separately
    const running = this.tweens;
    this.tweens = [];
    const still = running.filter((tw) => tw(dt));
    this.tweens = still.concat(this.tweens);
    this.idle(t);
    this.physics.update(dt);
    this.followCamera(dt, t);
    for (const h of this.highlights) (h.material as THREE.MeshBasicMaterial).opacity = 0.3 + Math.sin(t * 4) * 0.15;
    for (const st of this.standees) st.face(this.camera);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  /** Zombies and hordes sway and breathe while they wait. */
  private idle(t: number) {
    let i = 0;
    for (const m of [...this.zombies.values(), ...this.hordes]) {
      i++;
      if (m.hop || m.dying) continue;
      const phase = i * 1.7;
      m.obj.rotation.z = Math.sin(t * 1.4 + phase) * 0.07;
      if (m.obj.scale.y > 0.98) m.obj.scale.y = 1 + Math.sin(t * 2.1 + phase) * 0.025;
    }
  }

  /**
   * Glides the camera so the active piece stays in view, keeping the player's angle and zoom.
   * Pauses for a few seconds after the player moves the camera themselves.
   */
  private followCamera(dt: number, now: number) {
    if (!this.follow || this.dragging || this.physics.busy || now - this.userCameraAt < 4) return;
    const m = this.survivors.get(this.follow);
    if (!m) return;
    const goal = m.obj.position.clone().setY(0);
    // Keep the whole board framed: only drift a little toward the piece, never so far
    // that the board slides off one edge and leaves empty table on the other.
    goal.x = THREE.MathUtils.clamp(goal.x * 0.3, -1, 1);
    goal.z = THREE.MathUtils.clamp(goal.z * 0.5, FOLLOW_MIN_Z, FOLLOW_MAX_Z);
    const delta = goal.sub(this.controls.target).multiplyScalar(1 - Math.exp(-dt * 2));
    if (delta.lengthSq() < 1e-6) return;
    this.controls.target.add(delta);
    this.camera.position.add(delta);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    window.removeEventListener("pointermove", this.onDiceMove);
    window.removeEventListener("pointerup", this.onDiceUp);
    window.removeEventListener("resize", this.resize);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
