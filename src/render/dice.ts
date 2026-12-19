import * as THREE from "three";

/** Value on each face, in BoxGeometry material order: +x, -x, +y, -y, +z, -z (opposite faces add up to 7). */
export const FACE_VALUES = [3, 4, 1, 6, 2, 5];
export const FACE_NORMALS = [
  new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
];
const PIPS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [[0.27, 0.27], [0.73, 0.73]],
  3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
  4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
  5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]],
  6: [[0.27, 0.22], [0.73, 0.22], [0.27, 0.5], [0.73, 0.5], [0.27, 0.78], [0.73, 0.78]],
};

const SIZE = 0.32;
const THROW_TIME = 1.1; // seconds in the air and bouncing
const REST_TIME = 2.2; // seconds the dice stay on the table
const FADE_TIME = 0.4;

let materials: THREE.MeshStandardMaterial[] | null = null;
export function faceMaterials() {
  if (materials) return materials;
  materials = FACE_VALUES.map((v) => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "#f4efe2";
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "#1a1a1a"; // inked edge, to match the comic style
    g.lineWidth = 8;
    g.strokeRect(4, 4, 120, 120);
    g.fillStyle = v === 1 ? "#c62828" : "#1a1a1a";
    for (const [x, y] of PIPS[v]) {
      g.beginPath();
      g.arc(x * 128, y * 128, v === 1 ? 17 : 12, 0, Math.PI * 2);
      g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.45, transparent: true });
  });
  return materials;
}

/** Rotation that leaves `value` facing up, turned by `yaw` around the vertical. */
function restingRotation(value: number, yaw: number) {
  const n = FACE_NORMALS[FACE_VALUES.indexOf(value)];
  const q = new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 1, 0));
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q);
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

interface Die {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  end: THREE.Euler;
  spins: THREE.Vector3; // whole turns added on each axis, unwound during the throw
}

/** A pair of physical-looking dice that are thrown onto the table and land on the rolled values. */
export class DiceThrow {
  readonly group = new THREE.Group();
  private dice: Die[] = [];
  private age = 0;
  done = false;

  /** @param values the rolled numbers; @param at where on the table they land. */
  constructor(values: number[], at: THREE.Vector3, towardCamera: THREE.Vector3) {
    const geo = new THREE.BoxGeometry(SIZE, SIZE, SIZE);
    const mats = faceMaterials().map((m) => m.clone());
    const dir = towardCamera.clone().setY(0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    values.forEach((v, i) => {
      const mesh = new THREE.Mesh(geo, mats);
      mesh.castShadow = true;
      const offset = (i - (values.length - 1) / 2) * SIZE * 1.6;
      const to = at.clone().addScaledVector(side, offset + (Math.random() - 0.5) * 0.1).setY(SIZE / 2);
      const from = to.clone().addScaledVector(dir, 1.6).setY(1.4 + Math.random() * 0.3);
      const end = new THREE.Euler().setFromQuaternion(restingRotation(v, Math.random() * Math.PI * 2));
      const turns = () => (2 + Math.floor(Math.random() * 2)) * Math.PI * 2 * (Math.random() < 0.5 ? -1 : 1);
      const d: Die = { mesh, from, to, end, spins: new THREE.Vector3(turns(), turns(), turns()) };
      this.place(d, 0);
      this.group.add(mesh);
      this.dice.push(d);
    });
  }

  private place(d: Die, t: number) {
    const e = easeOut(t);
    d.mesh.position.lerpVectors(d.from, d.to, e);
    // Falls in, then two shrinking bounces
    const bounce = t < 0.45 ? (1 - t / 0.45) ** 2 * d.from.y : Math.abs(Math.sin(((t - 0.45) / 0.55) * Math.PI * 2)) * 0.25 * (1 - t);
    d.mesh.position.y = SIZE / 2 + bounce;
    const left = 1 - e;
    d.mesh.rotation.set(d.end.x + d.spins.x * left, d.end.y + d.spins.y * left, d.end.z + d.spins.z * left, d.end.order);
  }

  /** True once the dice have landed and show their values. */
  get landed() {
    return this.age >= THROW_TIME;
  }

  /** Fades the dice away now, e.g. when a new roll arrives. */
  clear() {
    this.age = Math.max(this.age, THROW_TIME + REST_TIME);
  }

  tick(dt: number) {
    this.age += dt;
    const t = Math.min(this.age / THROW_TIME, 1);
    for (const d of this.dice) this.place(d, t);
    const fade = (this.age - THROW_TIME - REST_TIME) / FADE_TIME;
    if (fade > 0)
      for (const d of this.dice)
        for (const m of d.mesh.material as THREE.MeshStandardMaterial[]) m.opacity = Math.max(0, 1 - fade);
    if (fade >= 1) this.done = true;
  }
}

export const DICE_LAND_MS = THROW_TIME * 1000;
