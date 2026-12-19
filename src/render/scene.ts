import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { BOXES, COLUMNS, RED_TENT, ROWS, SAFE, TENTS, cell, parse, type Cell, type Position } from "../engine/board";
import type { GameState, PlayerColor } from "../engine/types";
import { texture } from "./assets";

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

function boxPlaceholder() {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.32, 0.42),
    new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.8 }),
  );
  m.position.y = 0.16;
  m.castShadow = true;
  return m;
}

function tentPlaceholder(red: boolean) {
  const m = new THREE.Mesh(
    new THREE.ConeGeometry(red ? 0.48 : 0.38, red ? 0.7 : 0.55, 4),
    new THREE.MeshStandardMaterial({ color: red ? 0xb71c1c : 0x35695a, roughness: 0.7 }),
  );
  m.position.y = red ? 0.35 : 0.275;
  m.rotation.y = Math.PI / 4;
  m.castShadow = true;
  return m;
}

interface Mover {
  obj: THREE.Object3D;
  target: THREE.Vector3;
  dying?: boolean;
}

export class BoardScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private tiles = new Map<string, THREE.Mesh>();
  private survivors = new Map<string, Mover>();
  private zombies = new Map<Cell, Mover>();
  private hordes: Mover[] = [];
  private boxes = new Map<Cell, Standee>();
  private standees: Standee[] = [];
  private highlights: THREE.Mesh[] = [];
  private highlightCells: Position[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private clock = new THREE.Clock();
  private frame = 0;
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

    this.buildWorld();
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
    Object.assign(moon.shadow.camera, { left: -10, right: 10, top: 12, bottom: -12 });
    s.add(moon);
    const glow = new THREE.PointLight(0xffb060, 16, 9);
    glow.position.copy(worldOf(SAFE)).add(new THREE.Vector3(0, 2.6, 1.6));
    s.add(glow);

    // Table
    const table = new THREE.Mesh(
      new THREE.BoxGeometry(COLUMNS.length + 3, 0.4, ROWS + 7),
      new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 0.9 }),
    );
    table.position.set(0, -0.25, -0.6);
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

    // Boxes and tents
    for (const b of BOXES) {
      const st = new Standee("pieces/box.png", 0.7, 0.7, boxPlaceholder());
      st.position.copy(worldOf(b));
      s.add(st);
      this.boxes.set(b, st);
      this.standees.push(st);
    }
    for (const t of TENTS) {
      const red = t === RED_TENT;
      const st = new Standee(red ? "pieces/red-tent.png" : "pieces/tent.png", red ? 1 : 0.8, red ? 1 : 0.8, tentPlaceholder(red));
      st.position.copy(worldOf(t));
      s.add(st);
      this.standees.push(st);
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
          st.position.copy(worldOf(pos as Position));
          this.scene.add(st);
          this.standees.push(st);
          m = { obj: st, target: st.position.clone() };
          this.survivors.set(id, m);
        }
        const spread = ids.length > 1 ? 0.22 : 0;
        const angle = (i / ids.length) * Math.PI * 2;
        const safeSpread = pos === SAFE ? new THREE.Vector3((s.order.indexOf(id) - 2) * 0.9, 0, 1.2) : new THREE.Vector3();
        m.target = worldOf(pos as Position)
          .add(new THREE.Vector3(Math.cos(angle) * spread, 0, Math.sin(angle) * spread))
          .add(safeSpread);
        seen.add(id);
      });
    }
    for (const [id, m] of this.survivors)
      if (!seen.has(id)) {
        this.scene.remove(m.obj);
        this.survivors.delete(id);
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
      }
    for (const [c, m] of this.zombies)
      if (!s.zombies.includes(c)) {
        m.dying = true;
        this.zombies.delete(c);
        this.dyingList.push(m);
      }

    // Hordes: match each position to the nearest existing piece
    const remaining = [...this.hordes];
    const next: Mover[] = [];
    for (const h of s.hordes) {
      const target = worldOf(h);
      remaining.sort((a, b) => a.target.distanceTo(target) - b.target.distanceTo(target));
      let m = remaining.shift();
      if (!m) {
        const st = new Standee("pieces/horde.png", 1, 1, hordePlaceholder());
        st.position.copy(target);
        this.scene.add(st);
        this.standees.push(st);
        m = { obj: st, target };
      }
      m.target = target;
      next.push(m);
    }
    for (const m of remaining) {
      m.dying = true;
      this.dyingList.push(m);
    }
    this.hordes = next;

    // Opened boxes sink a little and darken
    for (const [c, st] of this.boxes)
      if (s.openedBoxes.includes(c) && !st.userData.opened) {
        st.userData.opened = true;
        st.scale.setScalar(0.75);
        st.placeholder.traverse((o) => {
          if (o instanceof THREE.Mesh) o.material = new THREE.MeshStandardMaterial({ color: 0x4a3420 });
        });
      }
  }

  private dyingList: Mover[] = [];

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

  private downAt = { x: 0, y: 0 };
  private onPointerDown = (e: PointerEvent) => {
    this.downAt = { x: e.clientX, y: e.clientY };
  };
  private onPointerUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 6) return; // was a drag
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([...this.highlights, ...this.tiles.values()], false);
    for (const h of hits) {
      const pos = h.object.userData.pos as Position | undefined;
      if (pos && this.highlightCells.includes(pos)) return this.onCellClick(pos);
    }
  };

  private resize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const t = this.clock.elapsedTime;
    const k = 1 - Math.exp(-dt * 8);
    for (const m of [...this.survivors.values(), ...this.hordes]) {
      const moving = m.obj.position.distanceTo(m.target) > 0.02;
      m.obj.position.lerp(m.target, k);
      m.obj.position.y = moving ? Math.abs(Math.sin(t * 14)) * 0.12 : 0;
    }
    this.dyingList = this.dyingList.filter((m) => {
      m.obj.scale.multiplyScalar(1 - dt * 3);
      m.obj.position.y -= dt * 0.5;
      if (m.obj.scale.x < 0.05) {
        this.scene.remove(m.obj);
        return false;
      }
      return true;
    });
    for (const h of this.highlights) (h.material as THREE.MeshBasicMaterial).opacity = 0.3 + Math.sin(t * 4) * 0.15;
    for (const st of this.standees) st.face(this.camera);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this.frame);
    window.removeEventListener("resize", this.resize);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
