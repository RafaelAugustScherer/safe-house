import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

/**
 * Comic book 3D props (supply crates and tents): flat cel shading in three
 * tones plus thick black ink lines on every hard edge, to match the inked
 * art of the cards and pieces.
 */

const ink = new LineMaterial({ color: 0x14100c, linewidth: 2.6 });

/** Ink line width is in screen pixels, so it needs the canvas size. */
export function setInkResolution(width: number, height: number) {
  ink.resolution.set(width, height);
}

let toonRamp: THREE.DataTexture | null = null;
function ramp() {
  if (!toonRamp) {
    toonRamp = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1);
    toonRamp.minFilter = toonRamp.magFilter = THREE.NearestFilter;
    toonRamp.needsUpdate = true;
  }
  return toonRamp;
}

function toon(color: number, map?: THREE.Texture) {
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp(), map: map ?? null, side: THREE.DoubleSide });
}

let grain: THREE.CanvasTexture | null = null;
/** Hand-drawn looking wood grain: light base with a few dark strokes. */
function woodGrain() {
  if (grain) return grain;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 32;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(60, 30, 10, 0.45)";
  g.lineWidth = 1.5;
  const strokes = [
    [4, 8, 60, 7, 120, 9],
    [10, 18, 50, 20, 96, 17],
    [30, 26, 80, 25, 124, 27],
  ];
  for (const [x1, y1, x2, y2, x3, y3] of strokes) {
    g.beginPath();
    g.moveTo(x1, y1);
    g.quadraticCurveTo(x2, y2, x3, y3);
    g.stroke();
  }
  g.fillStyle = "rgba(60, 30, 10, 0.5)";
  g.beginPath();
  g.ellipse(84, 13, 4, 2, 0, 0, Math.PI * 2);
  g.fill();
  grain = new THREE.CanvasTexture(c);
  grain.colorSpace = THREE.SRGBColorSpace;
  return grain;
}

/** One ink line object for all hard edges of the meshes under `root`. */
function inkEdges(root: THREE.Object3D, threshold = 30) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const parts: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.noInk) return;
    const edges = new THREE.EdgesGeometry(o.geometry, threshold);
    edges.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    parts.push(edges);
  });
  if (!parts.length) return null;
  const merged = mergeGeometries(parts);
  const lines = new LineSegments2(new LineSegmentsGeometry().fromEdgesGeometry(merged as THREE.EdgesGeometry), ink);
  lines.name = "ink";
  return lines;
}

function plank(w: number, h: number, d: number, mat: THREE.Material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Stable small angle per board space, so crates sit a little askew but never jump between visits. */
export function jitter(key: string, range: number) {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (((h >>> 0) % 1000) / 1000 - 0.5) * 2 * range;
}

const CRATE = 0.46;
const WALL = 0.03;

/** One side of the crate: horizontal boards, a frame and a diagonal brace. */
function crateWall(face: THREE.Material, frame: THREE.Material) {
  const g = new THREE.Group();
  const boards = 3;
  const bh = (CRATE - 0.02) / boards;
  for (let i = 0; i < boards; i++) {
    const b = plank(CRATE, bh - 0.012, WALL, face);
    b.position.y = 0.01 + bh * i + bh / 2;
    g.add(b);
  }
  const rail = (w: number, h: number, x: number, y: number) => {
    const r = plank(w, h, WALL * 1.4, frame);
    r.position.set(x, y, WALL * 0.6);
    g.add(r);
  };
  rail(CRATE, 0.06, 0, 0.03);
  rail(CRATE, 0.06, 0, CRATE - 0.03);
  rail(0.06, CRATE, -CRATE / 2 + 0.03, CRATE / 2);
  rail(0.06, CRATE, CRATE / 2 - 0.03, CRATE / 2);
  const span = Math.hypot(CRATE - 0.12, CRATE - 0.12);
  const brace = plank(span, 0.055, WALL * 1.2, frame);
  brace.position.set(0, CRATE / 2, WALL * 0.6);
  brace.rotation.z = Math.PI / 4;
  g.add(brace);
  return g;
}

/**
 * Wooden supply crate. Hollow, so the dark inside shows once the lid
 * (the child named "lid") is gone.
 */
export function crateModel(): THREE.Group {
  const crate = new THREE.Group();
  const face = toon(0xb9773a, woodGrain());
  const frame = toon(0x8a4f22, woodGrain());
  const inside = toon(0x3a2312);
  inside.side = THREE.DoubleSide;

  const body = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const w = crateWall(face, frame);
    const a = (i * Math.PI) / 2;
    w.rotation.y = a;
    w.position.set(Math.sin(a) * (CRATE / 2 - WALL / 2), 0, Math.cos(a) * (CRATE / 2 - WALL / 2));
    body.add(w);
  }
  const floor = plank(CRATE - WALL * 2, 0.02, CRATE - WALL * 2, inside);
  floor.position.y = 0.02;
  floor.userData.noInk = true;
  const hollow = new THREE.Mesh(new THREE.BoxGeometry(CRATE - WALL * 2.2, CRATE - 0.03, CRATE - WALL * 2.2), inside);
  hollow.position.y = CRATE / 2;
  hollow.material = inside.clone();
  (hollow.material as THREE.MeshToonMaterial).side = THREE.BackSide;
  hollow.userData.noInk = true;
  body.add(floor, hollow);
  const bodyInk = inkEdges(body);
  if (bodyInk) body.add(bodyInk);

  const lid = new THREE.Group();
  lid.name = "lid";
  const boards = 3;
  const bw = (CRATE + 0.03) / boards;
  for (let i = 0; i < boards; i++) {
    const b = plank(CRATE + 0.03, 0.035, bw - 0.012, face);
    b.rotation.y = Math.PI / 2;
    b.position.x = -CRATE / 2 - 0.015 + bw * i + bw / 2;
    lid.add(b);
  }
  for (const z of [-1, 1]) {
    const cleat = plank(CRATE + 0.03, 0.03, 0.06, frame);
    cleat.position.set(0, 0.03, (z * (CRATE - 0.06)) / 2);
    lid.add(cleat);
  }
  const lidInk = inkEdges(lid);
  if (lidInk) lid.add(lidInk);
  lid.position.y = CRATE + 0.018;

  crate.add(body, lid);
  return crate;
}

/** Pose that leans the crate's lid against its side, the way an opened crate is left. */
export const OPEN_LID = { x: CRATE / 2 + 0.1, y: 0.24, rotZ: -1.25 };

interface TentLook {
  width: number;
  length: number;
  height: number;
  canvas: number;
  trim: number;
  cross: boolean;
}

/** A canvas ridge tent with its door facing the players (+z). */
function tentModel(look: TentLook): THREE.Group {
  const tent = new THREE.Group();
  const { width, length, height } = look;
  const canvas = toon(look.canvas);
  const trim = toon(look.trim);
  const dark = new THREE.MeshBasicMaterial({ color: 0x0b0906, side: THREE.DoubleSide });

  const half = width / 2;
  const slope = Math.hypot(half, height);
  const tilt = Math.atan2(height, half);
  const panels: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const panel = plank(slope, 0.016, length, canvas);
    panel.position.set((side * half) / 2, height / 2, 0);
    panel.rotation.z = -side * tilt;
    tent.add(panel);
    panels.push(panel);
    const hem = plank(0.02, 0.03, length + 0.02, trim);
    hem.position.set(side * (half - 0.004), 0.015, 0);
    tent.add(hem);
  }
  const ridge = plank(0.03, 0.03, length + 0.1, trim);
  ridge.position.y = height + 0.01;
  tent.add(ridge);

  const gable = (z: number, door: boolean) => {
    const shape = new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(0, height)]);
    if (door) {
      const dw = half * 0.55;
      shape.holes.push(new THREE.Path([new THREE.Vector2(-dw, 0.001), new THREE.Vector2(0, height * 0.72), new THREE.Vector2(dw, 0.001)]));
    }
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), canvas);
    m.position.z = z;
    m.castShadow = true;
    return m;
  };
  tent.add(gable(length / 2, true), gable(-length / 2, false));

  const insideShape = new THREE.Shape([new THREE.Vector2(-half * 0.9, 0), new THREE.Vector2(half * 0.9, 0), new THREE.Vector2(0, height * 0.9)]);
  const inside = new THREE.Mesh(new THREE.ShapeGeometry(insideShape), dark);
  inside.position.z = length / 2 - 0.05;
  inside.userData.noInk = true;
  tent.add(inside);

  // Door flaps folded back flat against the front, hinged on the slanted door edge
  for (const side of [-1, 1]) {
    const flapShape = new THREE.Shape([
      new THREE.Vector2(side * half * 0.55, 0.002),
      new THREE.Vector2(side * half * 0.8, 0.002),
      new THREE.Vector2(0, height * 0.72),
    ]);
    const flap = new THREE.Mesh(new THREE.ShapeGeometry(flapShape), trim);
    flap.position.z = length / 2 + 0.006;
    tent.add(flap);
  }

  const pole = toon(0x2a2a2a);
  for (const z of [-1, 1]) {
    const p = plank(0.018, 0.12, 0.018, pole);
    p.position.set(0, height + 0.05, (z * (length + 0.06)) / 2);
    tent.add(p);
  }

  if (look.cross) {
    const white = toon(0xf4efe6);
    const arm = Math.min(slope, length) * 0.42;
    const thick = arm * 0.32;
    const a = arm / 2;
    const b = thick / 2;
    const outline = [[-b, -a], [b, -a], [b, -b], [a, -b], [a, b], [b, b], [b, a], [-b, a], [-b, b], [-a, b], [-a, -b], [-b, -b]];
    const crossGeo = new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))));
    for (const panel of panels) {
      const cross = new THREE.Mesh(crossGeo, white);
      cross.rotation.x = -Math.PI / 2;
      cross.position.y = 0.011;
      panel.add(cross);
    }
  }

  const ropeMat = new THREE.LineBasicMaterial({ color: 0x2a221a });
  const ropes: number[] = [];
  for (const z of [-1, 1]) {
    const top = new THREE.Vector3(0, height + 0.08, (z * (length + 0.06)) / 2);
    const peg = new THREE.Vector3(0, 0, z * (length / 2 + 0.16));
    ropes.push(top.x, top.y, top.z, peg.x, peg.y, peg.z);
  }
  const ropeGeo = new THREE.BufferGeometry();
  ropeGeo.setAttribute("position", new THREE.Float32BufferAttribute(ropes, 3));
  tent.add(new THREE.LineSegments(ropeGeo, ropeMat));

  const tentInk = inkEdges(tent);
  if (tentInk) tent.add(tentInk);
  return tent;
}

export function campTentModel() {
  return tentModel({ width: 0.62, length: 0.66, height: 0.42, canvas: 0x6f8133, trim: 0x4d5c22, cross: false });
}

export function redTentModel() {
  return tentModel({ width: 0.82, length: 0.82, height: 0.58, canvas: 0xc8231d, trim: 0x8e1410, cross: true });
}
