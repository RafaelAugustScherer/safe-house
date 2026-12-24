import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { BOXES, COLUMNS, RED_TENT, ROWS, SAFE, TENTS, cell, type Cell, type Position } from "../engine/board";
import { def } from "../engine/cards";
import type { GameState, LogEntry, PlayerColor, Threat } from "../engine/types";
import { texture } from "./assets";
import { DiceThrow } from "./dice";
import { MAX_ARENA, MIN_ARENA, PhysicsDice, type DiceArea } from "./physicsDice";
import {
  HORDE_MAX_YAW, OPEN_LID, PROP_SHAPES, centreOf, deckHeight, hasProp, hordeFrontShape, hordeShape, propPose, standPoint,
  survivorRadius, survivorShape, vehicleHalf, vehicleSpec, zombieShape, type VehicleSpec,
} from "./footprints";
import { campTentModel, crateModel, redTentModel, setInkResolution } from "./props";
import { disc, fitsAmong, freeSpot, overlaps, parkingSpot, rect, turn, type Point, type Pose, type Shape } from "./space";
import { liftHeight, planDrive, planWalk, tripAt, tripMeets, type Gait, type Trip } from "./trips";
import { after, confetti, gunshot, setGlow, setOpacity, slash, vehicleModel, type Tween } from "./fx";

const TILE = 1;
const GAP = 0.06;
export const COLOR_HEX: Record<PlayerColor, number> = {
  red: 0xe53935, blue: 0x1e88e5, green: 0x43a047, yellow: 0xfdd835, purple: 0x8e24aa,
};

export type HighlightKind = "move" | "drive" | "column" | "target";

/** World position of a board space (or the Safe House). */
export function worldOf(pos: Position): THREE.Vector3 {
  return vec(centreOf(pos));
}

const vec = (p: Point, y = 0) => new THREE.Vector3(p.x, y, p.z);

/** How far (world z) the camera may drift toward the active piece while following it. */
const FOLLOW_MIN_Z = -2.2;
const FOLLOW_MAX_Z = 1.2;

/** A flat picture that turns to face the camera, with a 3D placeholder until the art loads. */
class Standee extends THREE.Group {
  private plane: THREE.Mesh | null = null;
  /** Set where there is no room to turn all the way to the camera. */
  maxYaw: number | null = null;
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
    let yaw = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
    if (this.maxYaw !== null) {
      // Seen from behind, the back of the picture faces the camera instead
      if (Math.abs(yaw) > Math.PI / 2) yaw -= Math.sign(yaw) * Math.PI;
      yaw = THREE.MathUtils.clamp(yaw, -this.maxYaw, this.maxYaw);
    }
    this.plane.rotation.y = yaw;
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
  obj: Standee;
  /** Where it rests once all its moves are done. */
  target: THREE.Vector3;
  cell: Position;
  shape: (p: Point) => Shape;
  /** Half its width (survivors). */
  radius: number;
  gait: Gait;
  /** Resting places still to go to, oldest first. */
  path: THREE.Vector3[];
  trip: { plan: Trip; t: number } | null;
  /** Hold still (no new moves) until this many seconds have passed, e.g. while dying. */
  hold?: number;
  /** Seconds spent waiting for someone else to leave the spot it is going to. */
  waited?: number;
  /** Seconds since the piece landed, for the squash on landing. */
  landed?: number;
  /** Standing on a vehicle; it carries the piece. */
  riding?: { car: Car; seat: number; from: THREE.Vector3; t: number } | null;
}

/** A vehicle on the board, with its riders standing on top. */
interface Car {
  key: string;
  driver: string;
  spec: VehicleSpec;
  obj: THREE.Group;
  pose: Pose;
  cell: Position;
  path: Pose[];
  trip: { plan: Trip; t: number } | null;
}

const carShape = (c: Car): Shape => {
  const { hw, hd } = vehicleHalf(c.spec);
  return rect(c.pose, hw, hd, c.pose.yaw);
};

/** Seconds a parked vehicle takes to fade away. */
const CAR_FADE = 0.5;
/** Seconds a rider takes to climb onto a vehicle. */
const BOARDING = 0.5;

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);



export class BoardScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private tiles = new Map<string, THREE.Mesh>();
  private survivors = new Map<string, Mover>();
  private zombies = new Map<Cell, Standee>();
  private hordes: Mover[] = [];
  private boxes = new Map<Cell, THREE.Group>();
  private props: THREE.Group[] = [];
  /** The vehicle being driven, and every vehicle still on the board (one may be fading away). */
  private vehicle: Car | null = null;
  private cars: Car[] = [];
  /** Fallen zombies and survivors, until they have faded away. */
  private fallen = new Map<THREE.Object3D, Shape[]>();
  /** Seconds left of the fight being played; nobody moves meanwhile. */
  private fighting = 0;
  /** The horde lunging at a survivor, kept from turning into its neighbours. */
  private lunging: Standee | null = null;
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
    const place = (prop: THREE.Group, pos: Cell) => {
      const at = propPose(pos);
      prop.position.copy(vec(at));
      prop.rotation.y = at.yaw;
      prop.traverse((o) => (o.userData.pos = pos));
      s.add(prop);
      this.props.push(prop);
    };
    for (const b of BOXES) {
      const crate = crateModel();
      place(crate, b);
      this.boxes.set(b, crate);
    }
    for (const t of TENTS) {
      place(t === RED_TENT ? redTentModel() : campTentModel(), t);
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

    // Every piece gets its own free spot: first hordes and zombies, then survivors, then a vehicle
    const taken: Shape[] = [...PROP_SHAPES];

    // Hordes: match each position to the nearest existing piece
    const remaining = [...this.hordes];
    const next: Mover[] = [];
    for (const h of s.hordes) {
      const target = vec(standPoint(h));
      remaining.sort((a, b) => a.target.distanceTo(target) - b.target.distanceTo(target));
      let m = remaining.shift();
      if (!m) {
        const st = new Standee("pieces/horde.png", 1, 1, hordePlaceholder());
        st.position.copy(target);
        this.scene.add(st);
        this.standees.push(st);
        m = { obj: st, target, cell: h, shape: hordeFrontShape, radius: 0.46, gait: "shamble", path: [], trip: null };
        this.rise(st);
      }
      m.cell = h;
      this.moveTo(m, target);
      if (!m.trip && !m.path.length) this.settleHorde(m);
      taken.push(hasProp(h) ? hordeFrontShape(target) : hordeShape(target));
      next.push(m);
    }
    for (const m of remaining) this.strikeDown(m.obj, hitDelay.get(m.cell) ?? 0);
    this.hordes = next;

    // Zombies
    for (const z of s.zombies) {
      taken.push(zombieShape(centreOf(z)));
      if (this.zombies.has(z)) continue;
      const st = new Standee("pieces/zombie.png", 0.6, 0.9, zombiePlaceholder());
      st.position.copy(worldOf(z));
      this.scene.add(st);
      this.standees.push(st);
      this.zombies.set(z, st);
      this.rise(st);
    }
    for (const [c, obj] of this.zombies)
      if (!s.zombies.includes(c)) {
        this.zombies.delete(c);
        this.strikeDown(obj, hitDelay.get(c) ?? 0);
      }

    // Survivors: those who stay on their space keep their spot, newcomers find room beside them
    const onBoard = s.order.filter((id) => s.players[id].pos && s.players[id].status !== "dead");
    const riders = s.turn?.vehicle ? [s.turn.playerId, ...s.turn.vehicle.passengers] : [];
    const stays = (id: string) => this.survivors.get(id)?.cell === s.players[id].pos;
    const count = (pos: Position) => onBoard.filter((id) => s.players[id].pos === pos && !riders.includes(id)).length;
    for (const id of [...onBoard].sort((a, b) => Number(stays(b)) - Number(stays(a)))) {
      const pos = s.players[id].pos!;
      const index = s.order.indexOf(id);
      let m = this.survivors.get(id);
      const shape = m?.shape ?? survivorShape(index); // the picture stays when the turn order changes
      if (m && riders.includes(id)) {
        m.cell = pos;
        continue; // goes with the vehicle
      }
      let want = standPoint(pos);
      if (pos === SAFE) want.x += (index - 2) * 0.9;
      else if (m && !m.riding && stays(id) && count(pos) > 1) want = m.target;
      const target = vec(freeSpot(want, fitsAmong(shape, taken)));
      taken.push(shape(target));
      if (!m) {
        const st = new Standee(`pieces/survivor-${index + 1}.png`, 0.55, 0.82, survivorPlaceholder(s.players[id].color));
        st.position.copy(target);
        this.scene.add(st);
        this.standees.push(st);
        m = { obj: st, target, cell: pos, shape, radius: survivorRadius(index), gait: "hop", path: [], trip: null };
        this.survivors.set(id, m);
      }
      m.cell = pos;
      if (holdFor.has(id)) m.hold = Math.max(m.hold ?? 0, holdFor.get(id)!);
      if (respawning.has(id)) this.respawn(m, target);
      else this.moveTo(m, target);
    }
    for (const [id, m] of this.survivors)
      if (!onBoard.includes(id)) {
        // Killed for good: falls over in a red flash after the attack plays out
        this.survivors.delete(id);
        const obj = m.obj;
        this.tweens.push(after(holdFor.get(id) ?? 0, () => {
          setGlow(obj, 0xff1a1a, 1);
          this.fallOver(obj);
        }));
      }

    this.syncVehicle(s, taken, respawning);

    // Opened boxes pop their lid and darken (only animate boxes opened while watching)
    const firstUpdate = !this.seenState;
    this.seenState = true;
    for (const [c, st] of this.boxes)
      if (s.openedBoxes.includes(c) && !st.userData.opened) {
        st.userData.opened = true;
        this.openBox(st, firstUpdate);
      }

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
    this.finishMoves();
    const me = m.obj;
    const home = me.position.clone().setY(0);
    const attackerObj = this.objAt(threat);
    let targetPos = attackerObj?.position.clone().setY(0) ?? vec(standPoint(threat.cell as Position));
    const key = card.split("#")[0];
    let firearm = false;
    try {
      firearm = def(card).kind === "weapon" && (def(card) as { firearm?: boolean }).firearm === true;
    } catch {
      /* unknown card: treat as melee */
    }
    // A zombie found inside a tent pops out next to the survivor
    let tentZombie: Standee | null = null;
    if (threat.kind === "tentZombie") {
      targetPos = vec(freeSpot({ x: home.x + 0.45, z: home.z + 0.03 }, fitsAmong(zombieShape, this.shapesExcept(null))));
      tentZombie = new Standee("pieces/zombie.png", 0.6, 0.9, zombiePlaceholder());
      tentZombie.position.copy(targetPos);
      this.scene.add(tentZombie);
      this.standees.push(tentZombie);
      this.rise(tentZombie);
    }
    const lead = tentZombie ? 0.6 : 0;
    const dir = targetPos.clone().sub(home).setY(0);
    dir.normalize();
    const extra = tentZombie ? [zombieShape(targetPos)] : threat.kind === "horde" ? [hordeFrontShape(targetPos)] : [];
    let land: number;
    let struck = 0; // when the survivor's own lunge is over
    if (firearm) {
      const shots = key === "ak47" ? 3 : key === "glock" ? 2 : 1;
      for (let i = 0; i < shots; i++)
        this.tweens.push(after(lead + 0.25 + i * 0.12, () => {
          this.tweens.push(gunshot(this.scene, me.position, hit ? targetPos : targetPos.clone().add(new THREE.Vector3(0.4, 0, 0.2)), key === "shotgun"));
          // Recoil: a quick lean backwards
          let r = 0;
          this.tweens.push((dt) => {
            r += dt;
            me.rotation.z = r < 0.1 ? Math.sign(dir.x || 1) * Math.sin((r / 0.1) * Math.PI) * 0.12 : 0;
            return r < 0.1;
          });
        }));
      land = lead + 0.25 + (shots - 1) * 0.12 + 0.05;
    } else {
      // Lunge towards the target and back
      const reach = this.reach(home, dir, 0.5, m.shape, [...this.shapesExcept(me), ...extra]);
      let t = 0;
      const chainsaw = key === "chainsaw";
      const dur = chainsaw ? 0.9 : 0.5;
      this.tweens.push(after(lead, () =>
        this.tweens.push((dt) => {
          t += dt;
          const k = Math.min(t / dur, 1);
          const out = k < 0.3 ? k / 0.3 : k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
          if (!m.riding) me.position.copy(home).addScaledVector(dir, reach * out);
          if (chainsaw && k > 0.3 && k < 0.7) me.position.y = Math.abs(Math.sin(t * 120)) * 0.025;
          me.rotation.z = -Math.sin(out * Math.PI) * 0.25;
          if (k < 1) return true;
          me.rotation.z = 0;
          return false;
        }),
      ));
      land = lead + dur * 0.3;
      struck = lead + dur + 0.05;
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
      const counter = Math.max(land + 0.25, struck);
      const attacker = tentZombie ?? attackerObj;
      if (attacker) {
        if (threat.kind === "horde") this.lunging = attacker;
        const from = targetPos.clone();
        const back = dir.clone().negate();
        const shape = threat.kind === "horde" ? hordeFrontShape : zombieShape;
        const far = this.reach(from, back, from.distanceTo(home) * 0.55, shape, this.shapesExcept(attacker));
        let t = 0;
        // Once the survivor is back in place
        this.tweens.push(after(counter, () =>
          this.tweens.push((dt) => {
            t += dt;
            const k = Math.min(t / 0.45, 1);
            attacker.position.copy(from).addScaledVector(back, Math.sin(k * Math.PI) * far);
            if (k < 1) return true;
            if (tentZombie) this.fallOver(tentZombie); // it goes back into the tent
            return false;
          }),
        ));
      }
      this.tweens.push(after(counter + 0.2, () => this.pulse(playerId, 0xff1a1a)));
      land = counter + 0.45;
    }
    this.fighting = Math.max(this.fighting, land + 0.7);
    return land;
  }

  /** The zombie or horde standing at a threat's cell. */
  private objAt(threat: Threat): Standee | null {
    if (threat.kind === "zombie") return this.zombies.get(threat.cell) ?? null;
    if (threat.kind === "horde") return this.hordes.find((h) => h.cell === threat.cell)?.obj ?? null;
    return null;
  }

  /** The room taken right now by everything on the table except `self`. */
  private shapesExcept(self: THREE.Object3D | null): Shape[] {
    const out = [...PROP_SHAPES];
    for (const z of this.zombies.values()) if (z !== self) out.push(zombieShape(z.position));
    for (const h of this.hordes) if (h.obj !== self) out.push((h.obj.maxYaw === null ? hordeShape : hordeFrontShape)(h.obj.position));
    for (const m of this.survivors.values()) {
      if (m.obj === self) continue;
      if (!m.riding) out.push(m.shape(m.obj.position));
      if (m.hold) out.push(m.shape(m.target)); // about to climb up there
    }
    for (const c of this.cars) if (c.obj !== self) out.push(carShape(c));
    return out;
  }

  /** How far a piece can lunge (at most `max`) before it would touch something. */
  private reach(from: THREE.Vector3, dir: THREE.Vector3, max: number, shape: (p: Point) => Shape, obstacles: Shape[]) {
    const fits = fitsAmong(shape, obstacles);
    let d = 0;
    while (d + 0.02 <= max && fits(from.clone().addScaledVector(dir, d + 0.02))) d += 0.02;
    return d;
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
    m.trip = null;
    m.target = target;
    const obj = m.obj;
    const wait = Math.max(m.hold ?? 0, m.riding ? CAR_FADE : 0);
    m.hold = wait + 2.4;
    this.tweens.push(after(wait, () => {
      setGlow(obj, 0xff1a1a, 1);
      obj.position.y = 0;
      const tip = this.tipDirection(obj);
      let t = 0;
      this.tweens.push((dt) => {
        t += dt;
        const k = Math.min(t / 1.2, 1);
        this.tip(obj, tip, Math.min(k / 0.35, 1));
        if (k > 0.5) setOpacity(obj, 1 - (k - 0.5) / 0.5);
        if (k < 1) return true;
        obj.rotation.x = 0;
        obj.scale.setScalar(1);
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
        if ((m.trip || m.path.length || m.riding) && waited < 8) return true; // still on the way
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

  /** Shows the vehicle being driven with its riders on top, and takes it away when parked. */
  private syncVehicle(s: GameState, taken: Shape[], respawning: Set<string>) {
    const v = s.turn?.vehicle;
    const driver = v ? s.turn.playerId : null;
    const key = v ? v.card.split("#")[0] : null;
    const old = this.vehicle;
    if (old && (old.driver !== driver || old.key !== key)) {
      this.vehicle = null;
      // The last stretch: drive to where the driver got off, unless they died on the way
      const p = s.players[old.driver];
      if (p?.pos && p.status !== "dead" && !respawning.has(old.driver) && p.pos !== old.cell) this.driveTo(old, p.pos, taken);
      this.retire(old);
    }
    if (!v || !driver || !key) return;
    const pos = s.players[driver].pos!;
    if (!this.vehicle) {
      const spec = vehicleSpec(key);
      const half = vehicleHalf(spec);
      const pose = parkingSpot(standPoint(pos), [Math.PI / 2, 0], half, taken);
      const obj = vehicleModel(key);
      obj.position.copy(vec(pose));
      obj.rotation.y = pose.yaw;
      this.scene.add(obj);
      const car: Car = { key, driver, spec, obj, pose, cell: pos, path: [], trip: null };
      this.vehicle = car;
      this.cars.push(car);
      // Pops in with a little engine shudder, once the driver has hopped up
      let t = -BOARDING * 0.25;
      obj.scale.setScalar(0.001);
      this.tweens.push((dt) => {
        t += dt;
        if (t < 0) return true;
        const k = Math.min(t / 0.35, 1);
        obj.scale.setScalar(k < 1 ? Math.max(1 - Math.cos(k * Math.PI * 2.5) * (1 - k), 0.001) : 1);
        return k < 1;
      });
    } else if (this.vehicle.cell !== pos) this.driveTo(this.vehicle, pos, taken);
    // Riders climb on; the widest piece takes the roomiest seat
    const car = this.vehicle;
    const ids = [driver, ...v.passengers].filter((id) => this.survivors.has(id));
    const width = (id: string) => this.survivors.get(id)!.radius;
    ids.sort((a, b) => width(b) - width(a));
    ids.forEach((id, i) => {
      const m = this.survivors.get(id)!;
      const seat = Math.min(i, car.spec.seats.length - 1);
      m.path = [];
      m.trip = null;
      m.target = vec(car.path.at(-1) ?? car.pose);
      if (m.riding?.car !== car || m.riding.seat !== seat) m.riding = { car, seat, from: m.obj.position.clone(), t: 0 };
    });
  }

  private driveTo(car: Car, pos: Position, taken: Shape[]) {
    const last = car.path.at(-1) ?? car.pose;
    const want = standPoint(pos);
    const heading = Math.atan2(want.x - last.x, want.z - last.z);
    car.cell = pos;
    car.path.push(parkingSpot(want, [heading, Math.PI / 2, 0], vehicleHalf(car.spec), taken));
  }

  /** Waits for the last stretch, fades the vehicle away, then lets the riders step down. */
  private retire(car: Car) {
    let waited = 0;
    let t = 0;
    this.tweens.push((dt) => {
      waited += dt;
      if (t === 0 && (car.trip || car.path.length) && waited < 8) return true;
      t += dt;
      const k = Math.min(t / CAR_FADE, 1);
      setOpacity(car.obj, 1 - k);
      if (k < 1) return true;
      this.scene.remove(car.obj);
      this.cars = this.cars.filter((c) => c !== car);
      for (const m of this.survivors.values()) if (m.riding?.car === car) m.riding = null;
      return false;
    });
  }

  private stepCar(car: Car, dt: number) {
    if (!car.trip && car.path.length) {
      if (this.someoneMoving() || this.boarding(car)) return;
      const plan = planDrive(car.pose, car.path[0], vehicleHalf(car.spec), this.shapesExcept(car.obj));
      const { hw } = vehicleHalf(car.spec);
      if (tripMeets(plan, (p) => disc(p, hw), this.fallenShapes())) return;
      car.path.shift();
      car.trip = { plan, t: 0 };
    }
    if (!car.trip) return;
    car.trip.t = Math.min(car.trip.t + dt / car.trip.plan.dur, 1);
    const p = tripAt(car.trip.plan, car.trip.t);
    car.pose = { x: p.x, z: p.z, yaw: p.yaw };
    car.obj.position.set(p.x, p.y + Math.abs(Math.sin(car.trip.t * Math.PI * 6)) * 0.02, p.z);
    car.obj.rotation.y = p.yaw;
    car.obj.traverse((o) => o.name === "wheel" && (o.rotation.x += dt * 20));
    if (car.trip.t >= 1) car.trip = null;
  }

  private boarding(car: Car) {
    return [...this.survivors.values()].some((m) => m.riding?.car === car && m.riding.t < 1);
  }

  /** Keeps riders on top of their vehicle. */
  private carryRiders(dt: number) {
    for (const m of this.survivors.values()) {
      const r = m.riding;
      if (!r) continue;
      const seat = turn(r.car.spec.seats[r.seat], r.car.pose.yaw);
      const deck = deckHeight(r.car.spec);
      const to = new THREE.Vector3(r.car.pose.x + seat.x, r.car.obj.position.y + deck, r.car.pose.z + seat.z);
      r.t = Math.min(r.t + dt / BOARDING, 1);
      if (r.t < 1) {
        const far = Math.hypot(to.x - r.from.x, to.z - r.from.z) > 0.5;
        const k = THREE.MathUtils.smoothstep(r.t, 0.25, 0.75);
        m.obj.position.lerpVectors(r.from, to, k).setY(liftHeight(r.t, r.from.y, to.y, far ? undefined : deck + 0.12));
      } else m.obj.position.copy(to);
    }
  }

  private seenState = false;

  /** Queues a move to `target` unless the piece is already there or heading there. */
  private moveTo(m: Mover, target: THREE.Vector3) {
    m.target = target;
    const last = m.path.at(-1) ?? (m.trip ? vec(m.trip.plan.points.at(-1)!) : m.obj.position);
    if (m.riding) m.path = [target.clone()];
    else if (last.distanceTo(target) > 0.01) m.path.push(target.clone());
  }

  /** Puts every piece where it was going, so a fight starts from rest. */
  private finishMoves() {
    for (const c of this.cars) {
      c.pose = c.path.at(-1) ?? (c.trip ? tripAt(c.trip.plan, 1) : c.pose);
      c.path = [];
      c.trip = null;
      c.obj.position.copy(vec(c.pose));
      c.obj.rotation.y = c.pose.yaw;
    }
    for (const m of this.survivors.values()) if (m.riding) m.riding.t = 1;
    this.carryRiders(0);
    for (const m of [...this.survivors.values(), ...this.hordes]) {
      if (m.riding || m.hold || (!m.trip && !m.path.length)) continue;
      m.obj.position.copy(m.target);
      m.obj.rotation.z = 0;
      m.path = [];
      m.trip = null;
      if (m.gait === "shamble") this.settleHorde(m);
    }
  }

  /** Pieces move one at a time, and never during a fight, so two of them never cross. */
  private someoneMoving() {
    if (this.fighting > 0) return true;
    return [...this.survivors.values(), ...this.hordes, ...this.cars].some((m) => m.trip);
  }

  private fallenShapes() {
    return [...this.fallen.values()].flat();
  }

  /** A horde at rest turns freely to the camera, unless a box or tent is right behind it. */
  private settleHorde(m: Mover) {
    const roomToTurn = !PROP_SHAPES.some((o) => overlaps(hordeShape(m.obj.position), o));
    m.obj.maxYaw = roomToTurn && this.lunging !== m.obj ? null : HORDE_MAX_YAW;
  }

  /** Advances a piece along its queued moves. */
  private stepMover(m: Mover, dt: number) {
    if (m.hold && m.hold > 0) {
      m.hold = Math.max(0, m.hold - dt);
      return;
    }
    if (m.riding) return;
    if (!m.trip && m.path.length && !this.someoneMoving()) {
      const others = this.shapesExcept(m.obj);
      const fits = fitsAmong(m.shape, others);
      let to: Point = m.path[0];
      if (!fits(to)) {
        // Someone is still standing there: let them go first, or stop beside them if they stay
        m.waited = (m.waited ?? 0) + dt;
        if (m.waited < 1) return;
        to = freeSpot(to, fits);
      }
      const here = m.shape(m.obj.position);
      const plan = planWalk(m.obj.position, to, m.shape, others.filter((o) => !overlaps(here, o)), m.gait);
      if (tripMeets(plan, m.shape, this.fallenShapes())) return; // wait for the fallen to fade away
      m.waited = 0;
      if (to === m.path[0] || m.path.length > 1) m.path.shift();
      // Catch up faster when several moves are queued (e.g. after a reconnect)
      if (m.path.length > 2) plan.dur *= 0.5;
      m.trip = { plan, t: 0 };
      if (m.gait === "shamble") m.obj.maxYaw = HORDE_MAX_YAW;
    }
    if (m.trip) {
      const h = m.trip;
      h.t = Math.min(h.t + dt / h.plan.dur, 1);
      const p = tripAt(h.plan, h.t);
      m.obj.position.set(p.x, p.y, p.z);
      if (m.gait === "shamble") m.obj.rotation.z = Math.sin(h.t * Math.PI * 2) * 0.12;
      if (h.t >= 1) {
        m.trip = null;
        m.landed = 0;
        m.obj.rotation.z = 0;
        if (m.gait === "shamble" && !m.path.length) this.settleHorde(m);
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

  /** Which way a piece can fall flat without landing on anything: back, forward, or 0 when there is no room. */
  private tipDirection(obj: THREE.Object3D): -1 | 0 | 1 {
    const others = this.shapesExcept(obj);
    const { x, z } = obj.position;
    for (const way of [-1, 1] as const)
      if (!others.some((o) => overlaps(rect({ x, z: z + way * 0.45 }, 0.24, 0.45), o))) return way;
    return 0;
  }

  /** Tips a piece over (k = 0..1), or shrinks it into the ground where it has no room to fall. */
  private tip(obj: THREE.Object3D, way: -1 | 0 | 1, k: number) {
    if (way) obj.rotation.x = way * k * (Math.PI / 2) * 0.95;
    else obj.scale.y = Math.max(1 - k, 0.01);
  }

  /** Falls once the blow lands; until it has faded away, nobody walks through it. */
  private strikeDown(obj: THREE.Object3D, delay: number) {
    this.fallen.set(obj, [zombieShape(obj.position)]);
    this.tweens.push(after(delay, () => this.fallOver(obj)));
  }

  /** A killed zombie (or horde) jolts, tips over backwards, then sinks and fades away. */
  private fallOver(obj: THREE.Object3D) {
    let t = 0;
    const dir = Math.random() < 0.5 ? -1 : 1;
    const startX = obj.position.x;
    const { z } = obj.position;
    obj.position.y = 0;
    const way = this.tipDirection(obj);
    this.fallen.set(obj, [disc(obj.position, 0.22), rect({ x: startX, z: z + way * 0.45 }, 0.24, way ? 0.45 : 0.05)]);
    this.tweens.push((dt) => {
      t += dt;
      if (t < 0.15) obj.position.x = startX + Math.sin(t * 90) * 0.04; // hit jolt
      else if (t < 0.6) {
        const k = (t - 0.15) / 0.45;
        obj.position.x = startX;
        this.tip(obj, way, k * k);
        if (way) obj.rotation.z = dir * k * 0.15;
      } else if (t < 0.75) obj.position.y = Math.sin(((t - 0.6) / 0.15) * Math.PI) * 0.04; // thud
      else if (t < 2.2) {
        const k = (t - 1.2) / 1;
        if (k > 0) {
          setOpacity(obj, 1 - k);
          obj.position.y = -k * 0.15;
        }
      } else {
        this.scene.remove(obj);
        this.fallen.delete(obj);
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

  /** Where dice are thrown: the biggest ring around the middle of the current view that fits the screen and the table. */
  private diceArea(): DiceArea {
    this.camera.updateMatrixWorld();
    const onScreen = (p: THREE.Vector3) => {
      p.project(this.camera);
      return Math.abs(p.x) < 0.97 && Math.abs(p.y) < 0.97;
    };
    for (let radius = MAX_ARENA; ; radius -= 0.1) {
      const center = this.controls.target.clone().setY(0);
      const side = (COLUMNS.length + 3) / 2 - radius;
      center.x = THREE.MathUtils.clamp(center.x, -side, side);
      center.z = THREE.MathUtils.clamp(center.z, worldOf(SAFE).z + 0.2 + radius, ROWS / 2 + 2.5 - radius);
      const edge = Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2);
      if (radius <= MIN_ARENA || edge.every((a) => onScreen(new THREE.Vector3(center.x + Math.sin(a) * radius, 0, center.z + Math.cos(a) * radius))))
        return { center, radius: Math.max(radius, MIN_ARENA) };
    }
  }

  /**
   * Hands the local player `count` physics dice to throw (drag and let go, or throwDice()).
   * `onDone` gets the faces that landed up and the recorded throw.
   */
  holdDice(count: number, onDone: (values: number[], replay: string) => void) {
    this.dice?.clear();
    this.follow = null; // keep the camera still while throwing
    this.physics.hold(count, this.diceArea(), this.camera.position, onDone);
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
    this.physics.play(first, this.diceArea(), () => (rest.length ? setTimeout(() => this.playThrows(rest, onEnd), 500) : onEnd()));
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
    if (this.fighting > 0 && (this.fighting -= dt) <= 0) {
      this.lunging = null;
      for (const h of this.hordes) this.settleHorde(h);
    }
    for (const m of [...this.survivors.values(), ...this.hordes]) this.stepMover(m, dt);
    for (const c of [...this.cars]) this.stepCar(c, dt);
    // Tweens may start new tweens while running, so collect those separately
    const running = this.tweens;
    this.tweens = [];
    const still = running.filter((tw) => tw(dt));
    this.tweens = still.concat(this.tweens);
    this.carryRiders(dt);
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
    const busy = new Set(this.hordes.filter((h) => h.trip).map((h) => h.obj));
    for (const obj of [...this.zombies.values(), ...this.hordes.map((h) => h.obj)]) {
      i++;
      if (busy.has(obj) || this.fallen.has(obj)) continue;
      const phase = i * 1.7;
      obj.rotation.z = Math.sin(t * 1.4 + phase) * 0.05;
      if (obj.scale.y > 0.98) obj.scale.y = 1 + Math.sin(t * 2.1 + phase) * 0.025;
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
