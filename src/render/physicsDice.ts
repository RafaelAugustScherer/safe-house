import * as CANNON from "cannon-es";
import * as THREE from "three";
import { FACE_NORMALS, FACE_VALUES, faceMaterials } from "./dice";

/*
 * Physics dice, ported from Dream Card Game (src/board/dice.ts there): the player drags
 * the dice and lets go (or presses Space), cannon-es simulates the throw, and the faces
 * that land up are the roll. Each throw is recorded so other players watch the same throw.
 */

const SIZE = 0.5;
const GRAVITY = -50;
const STEP = 1 / 120;
/** Smallest and largest radius of the dice ring, in board spaces. */
export const MIN_ARENA = 2.4;
export const MAX_ARENA = 4.4;
const MAX_ROLL = 7; // seconds before a throw is read as it lies
const STILL = 0.35; // seconds on the same face in the same spot to count as stopped
const REC_FPS = 30;
const SHOW_AFTER = 4; // seconds the dice stay after landing
const FADE = 0.5;

interface Die {
  mesh: THREE.Mesh;
  body: CANNON.Body;
  still: number;
  anchor?: { x: number; y: number; z: number; top: number };
}

/** Where dice are thrown: a ring on the table. */
export interface DiceArea {
  center: THREE.Vector3;
  radius: number;
}

type State = "idle" | "held" | "grabbed" | "rolling" | "replay" | "resting";

/** Value facing up for a die turned by `q`, and how flat it lies (1 = flat). */
function topFace(q: CANNON.Quaternion | THREE.Quaternion): { value: number; flat: number } {
  const quat = new THREE.Quaternion(q.x, q.y, q.z, q.w);
  let best = -2;
  let value = 1;
  FACE_NORMALS.forEach((n, i) => {
    const y = n.clone().applyQuaternion(quat).y;
    if (y > best) {
      best = y;
      value = FACE_VALUES[i];
    }
  });
  return { value, flat: best };
}

const r3 = (n: number) => Math.round(n * 1000);

export class PhysicsDice {
  readonly group = new THREE.Group();
  private world = new CANNON.World({ gravity: new CANNON.Vec3(0, GRAVITY, 0) });
  private diceMat = new CANNON.Material("dice");
  private walls: CANNON.Body[] = [];
  private dice: Die[] = [];
  private state: State = "idle";
  private center = new THREE.Vector3();
  private radius = MIN_ARENA;
  private home = new THREE.Vector3();
  private side = new THREE.Vector3(1, 0, 0);
  private time = 0;
  private since = 0;
  private trail: Array<{ p: THREE.Vector3; t: number }> = [];
  private frames: number[][] = [];
  private nextFrame = 0;
  private replay: { frames: number[][]; t: number } | null = null;
  private onDone: ((values: number[], replay: string) => void) | null = null;
  private onReplayEnd: (() => void) | null = null;
  private ring: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.world.allowSleep = false;
    (this.world.solver as CANNON.GSSolver).iterations = 12;
    const floorMat = new CANNON.Material("floor");
    const railMat = new CANNON.Material("rail");
    this.world.addContactMaterial(new CANNON.ContactMaterial(this.diceMat, floorMat, { friction: 0.28, restitution: 0.32 }));
    this.world.addContactMaterial(new CANNON.ContactMaterial(this.diceMat, railMat, { friction: 0.05, restitution: 0.55 }));
    this.world.addContactMaterial(new CANNON.ContactMaterial(this.diceMat, this.diceMat, { friction: 0.12, restitution: 0.35 }));
    const floor = new CANNON.Body({ mass: 0, material: floorMat, shape: new CANNON.Plane() });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(floor);
    // An invisible ring of walls keeps the dice in the throwing area
    const sides = 16;
    const wallLen = 2 * MAX_ARENA * Math.tan(Math.PI / sides) + 0.1;
    for (let i = 0; i < sides; i++) {
      const wall = new CANNON.Body({ mass: 0, material: railMat, shape: new CANNON.Box(new CANNON.Vec3(wallLen / 2, 2, 0.1)) });
      wall.quaternion.setFromEuler(0, (i / sides) * Math.PI * 2, 0);
      this.world.addBody(wall);
      this.walls.push(wall);
    }
    // The visible dice ring, shown while dice are in play
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(MIN_ARENA - 0.06, MIN_ARENA, 64),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.03;
    this.group.add(this.ring);
  }

  /** True while the local player still has to throw. */
  get waiting() {
    return this.state === "held" || this.state === "grabbed";
  }
  /** Dice are being held, thrown or replayed. */
  get busy() {
    return this.state === "held" || this.state === "grabbed" || this.state === "rolling" || this.state === "replay";
  }
  get grabbed() {
    return this.state === "grabbed";
  }

  private placeRing({ center, radius }: DiceArea) {
    this.center.copy(center).setY(0);
    if (radius !== this.radius) {
      this.radius = radius;
      this.ring.geometry.dispose();
      this.ring.geometry = new THREE.RingGeometry(radius - 0.06, radius, 96);
    }
    this.ring.position.set(this.center.x, 0.03, this.center.z);
    this.walls.forEach((w, i) => {
      const a = (i / this.walls.length) * Math.PI * 2;
      w.position.set(this.center.x + Math.sin(a) * (radius + 0.1), 2, this.center.z + Math.cos(a) * (radius + 0.1));
    });
  }

  private makeDice(count: number) {
    this.clear();
    const geo = new THREE.BoxGeometry(SIZE, SIZE, SIZE);
    const mats = faceMaterials().map((m) => m.clone());
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mats);
      mesh.castShadow = true;
      const body = new CANNON.Body({
        mass: 1,
        material: this.diceMat,
        shape: new CANNON.Box(new CANNON.Vec3(SIZE / 2, SIZE / 2, SIZE / 2)),
        linearDamping: 0.12,
        angularDamping: 0.12,
        type: CANNON.Body.KINEMATIC,
      });
      body.quaternion.setFromEuler(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.world.addBody(body);
      this.group.add(mesh);
      this.dice.push({ mesh, body, still: 0 });
    }
  }

  /** Removes the dice from the table. */
  clear() {
    for (const d of this.dice) {
      this.world.removeBody(d.body);
      this.group.remove(d.mesh);
    }
    this.dice = [];
    this.state = "idle";
    this.replay = null;
  }

  /**
   * Puts `count` dice in the player's hand, hovering at the edge of the ring around `area`
   * on the side facing `camera`. `onDone` gets the landed values and the recorded throw.
   */
  hold(count: number, area: DiceArea, camera: THREE.Vector3, onDone: (values: number[], replay: string) => void) {
    this.placeRing(area);
    this.makeDice(count);
    const dir = camera.clone().sub(this.center).setY(0).normalize();
    this.side.set(-dir.z, 0, dir.x);
    this.home.copy(this.center).addScaledVector(dir, this.radius - 0.5).setY(0.9);
    this.onDone = onDone;
    this.state = "held";
    this.hover(0);
  }

  /** Point on the table under the pointer, to grab the dice from. */
  isNear(point: THREE.Vector3) {
    return this.waiting && point.clone().setY(0).distanceTo(this.home.clone().setY(0)) < 1;
  }

  grab(point: THREE.Vector3) {
    if (!this.waiting) return false;
    this.state = "grabbed";
    this.trail = [];
    this.moveGrab(point);
    return true;
  }

  moveGrab(point: THREE.Vector3) {
    if (this.state !== "grabbed") return;
    const p = point.clone().sub(this.center).setY(0);
    if (p.length() > this.radius - 0.4) p.setLength(this.radius - 0.4);
    p.add(this.center).setY(1.1);
    this.trail.push({ p, t: performance.now() });
    if (this.trail.length > 12) this.trail.shift();
    this.home.copy(p);
  }

  /** Lets go of grabbed dice: they fly the way the pointer was moving (or toward the middle). */
  release() {
    if (this.state !== "grabbed") return;
    const now = performance.now();
    const recent = this.trail.filter((s) => now - s.t < 110);
    let vel: THREE.Vector3 | null = null;
    if (recent.length >= 2) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      const dt = Math.max(0.016, (b.t - a.t) / 1000);
      vel = b.p.clone().sub(a.p).divideScalar(dt).setY(0);
    }
    if (!vel || vel.length() < 1.5) vel = this.center.clone().sub(this.home).setY(0).setLength(5 * this.push);
    vel.clampLength(3.5, 12 * this.push);
    this.launch(vel);
  }

  /** Throws held dice toward the middle of the ring (Space or the Throw button). */
  autoThrow() {
    if (!this.waiting) return;
    const target = this.center.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 0, (Math.random() - 0.5) * 1.4));
    this.launch(target.sub(this.home).setY(0).setLength((5 + Math.random() * 3) * this.push));
  }

  /** Throws get stronger with the ring, so the dice still cross it. */
  private get push() {
    return Math.sqrt(this.radius / MIN_ARENA);
  }

  private launch(vel: THREE.Vector3) {
    this.state = "rolling";
    this.since = this.time;
    this.frames = [];
    this.nextFrame = 0;
    for (const d of this.dice) {
      d.body.type = CANNON.Body.DYNAMIC;
      d.body.mass = 1;
      d.body.updateMassProperties();
      d.body.velocity.set(vel.x * (0.9 + Math.random() * 0.2), 2 + Math.random() * 2, vel.z * (0.9 + Math.random() * 0.2));
      d.body.angularVelocity.set((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30);
      d.still = 0;
      d.anchor = undefined;
    }
  }

  /**
   * Plays a recorded throw in `area` (the viewer's own view). A throw from a bigger ring is
   * drawn smaller, dice included, so it is always on screen and the dice never overlap.
   * `onEnd` runs once the dice have landed.
   */
  play(replay: string, area: DiceArea, onEnd: () => void) {
    const rows = replay.split(";").map((f) => f.split(",").map(Number));
    const count = rows[0]?.length / 7;
    if (!count || !Number.isInteger(count)) return onEnd();
    this.placeRing(area);
    let far = 0;
    for (const f of rows) for (let o = 0; o < f.length; o += 7) far = Math.max(far, Math.hypot(f[o], f[o + 2]) / 1000);
    const fit = Math.min(1, (this.radius - 0.3) / Math.max(far, 0.01));
    if (fit < 1)
      for (const f of rows)
        for (let o = 0; o < f.length; o += 7) {
          f[o] *= fit;
          f[o + 1] *= fit;
          f[o + 2] *= fit;
        }
    this.makeDice(count);
    for (const d of this.dice) d.mesh.scale.setScalar(fit);
    this.replay = { frames: rows, t: 0 };
    this.onReplayEnd = onEnd;
    this.state = "replay";
    this.showFrame(rows[0]);
  }

  private showFrame(f: number[]) {
    this.dice.forEach((d, i) => {
      const o = i * 7;
      d.mesh.position.set(this.center.x + f[o] / 1000, f[o + 1] / 1000, this.center.z + f[o + 2] / 1000);
      d.mesh.quaternion.set(f[o + 3] / 1000, f[o + 4] / 1000, f[o + 5] / 1000, f[o + 6] / 1000).normalize();
    });
  }

  private record() {
    this.frames.push(
      this.dice.flatMap((d) => {
        const p = d.body.position;
        const q = d.body.quaternion;
        return [r3(p.x - this.center.x), r3(p.y), r3(p.z - this.center.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)];
      }),
    );
  }

  update(dt: number) {
    this.time += dt;
    const ringTarget = this.state === "idle" || this.state === "resting" ? 0 : 0.35;
    const rm = this.ring.material as THREE.MeshBasicMaterial;
    rm.opacity += (ringTarget - rm.opacity) * Math.min(1, dt * 6);

    if (this.state === "replay" && this.replay) {
      const r = this.replay;
      r.t += dt;
      const fi = r.t * REC_FPS;
      const i = Math.min(Math.floor(fi), r.frames.length - 1);
      const a = r.frames[i];
      const b = r.frames[Math.min(i + 1, r.frames.length - 1)];
      const k = fi - Math.floor(fi);
      this.showFrame(a.map((v, j) => v + (b[j] - v) * (i + 1 < r.frames.length ? k : 0)));
      if (i >= r.frames.length - 1) {
        this.rest();
        this.onReplayEnd?.();
        this.onReplayEnd = null;
      }
      return;
    }
    if (this.state === "resting") {
      const fade = (this.time - this.since - SHOW_AFTER) / FADE;
      if (fade > 0)
        for (const d of this.dice) for (const m of d.mesh.material as THREE.MeshStandardMaterial[]) m.opacity = Math.max(0, 1 - fade);
      if (fade >= 1) this.clear();
      return;
    }
    if (this.waiting) this.hover(dt);
    if (this.state === "idle") return;
    this.world.step(STEP, Math.min(dt, 0.1), 12);
    if (this.state === "rolling") {
      while (this.time - this.since >= this.nextFrame / REC_FPS) {
        this.record();
        this.nextFrame++;
      }
      this.watchRoll(dt);
    }
    for (const d of this.dice) {
      d.mesh.position.set(d.body.position.x, d.body.position.y, d.body.position.z);
      d.mesh.quaternion.set(d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w);
    }
  }

  private rest() {
    this.state = "resting";
    this.since = this.time;
    for (const d of this.dice) for (const m of d.mesh.material as THREE.MeshStandardMaterial[]) m.transparent = true;
  }

  private hover(dt: number) {
    this.dice.forEach((d, i) => {
      const offset = (i - (this.dice.length - 1) / 2) * (this.state === "grabbed" ? 0.3 : 0.45);
      const bob = this.state === "held" ? Math.sin(this.time * 3 + i) * 0.08 : 0;
      const target = this.home.clone().addScaledVector(this.side, offset).setY(this.home.y + bob);
      const k = dt ? Math.min(1, dt * 18) : 1;
      d.body.position.x += (target.x - d.body.position.x) * k;
      d.body.position.y += (target.y - d.body.position.y) * k;
      d.body.position.z += (target.z - d.body.position.z) * k;
      const spin = new CANNON.Quaternion();
      spin.setFromEuler(dt * 1.3, dt * 2.1, dt * 0.7);
      d.body.quaternion = d.body.quaternion.mult(spin);
      d.mesh.position.set(d.body.position.x, d.body.position.y, d.body.position.z);
      d.mesh.quaternion.set(d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w);
    });
  }

  private watchRoll(dt: number) {
    for (const d of this.dice) this.watchDie(d, dt);
    const settled = this.dice.every((d) => d.still > STILL);
    if (!settled && this.time - this.since <= MAX_ROLL) return;
    this.record();
    const values = this.dice.map((d) => {
      d.body.type = CANNON.Body.STATIC;
      d.body.velocity.set(0, 0, 0);
      d.body.angularVelocity.set(0, 0, 0);
      return topFace(d.body.quaternion).value;
    });
    const replay = this.frames.map((f) => f.join(",")).join(";");
    const done = this.onDone;
    this.onDone = null;
    this.rest();
    done?.(values, replay);
  }

  /** A die counts as stopped when it stays on the same face in the same spot (Dream's rule). */
  private watchDie(d: Die, dt: number) {
    const at = d.body.position;
    if (at.y < -1 || at.clone().vsub(new CANNON.Vec3(this.center.x, 0, this.center.z)).length() > this.radius + 1) {
      d.body.position.set(this.center.x, 1, this.center.z);
      d.body.velocity.set(0, 0, 0);
    }
    const { value: top, flat } = topFace(d.body.quaternion);
    const a = d.anchor;
    if (a && a.top === top && Math.hypot(at.x - a.x, at.y - a.y, at.z - a.z) < 0.02 && d.body.velocity.length() < 0.3) d.still += dt;
    else {
      d.anchor = { x: at.x, y: at.y, z: at.z, top };
      d.still = 0;
    }
    // Leaning on the other die or the wall: nudge it, like a cocked real die
    if (d.still > STILL && flat < 0.985) {
      d.still = 0;
      d.anchor = undefined;
      d.body.velocity.set((Math.random() - 0.5) * 2, 2.5, (Math.random() - 0.5) * 2);
      d.body.angularVelocity.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
    }
  }
}
