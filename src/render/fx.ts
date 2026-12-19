import * as THREE from "three";

/** A running animation; returns false when finished. */
export type Tween = (dt: number) => boolean;

/** Runs `fn` once after `sec` seconds. */
export function after(sec: number, fn: () => void): Tween {
  let t = 0;
  return (dt) => {
    t += dt;
    if (t < sec) return true;
    fn();
    return false;
  };
}

/** Makes every material under `obj` fade-able and sets its opacity. */
export function setOpacity(obj: THREE.Object3D, opacity: number) {
  obj.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.Sprite || o instanceof THREE.Line)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      m.transparent = true;
      m.opacity = opacity;
    }
  });
}

/** Tints every lit material under `obj` (e.g. red when hit, green when infected); 0 clears it. */
export function setGlow(obj: THREE.Object3D, color: number, amount: number) {
  obj.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material])
      if (m instanceof THREE.MeshStandardMaterial) {
        m.emissive.set(color);
        m.emissiveIntensity = amount;
      }
  });
}

// ------------------------------------------------------------------ sprites

const spriteTextures = new Map<string, THREE.Texture>();
function spriteTexture(kind: "flash" | "slash" | "spark") {
  let t = spriteTextures.get(kind);
  if (t) return t;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.lineJoin = "round";
  if (kind === "flash") {
    // Comic muzzle flash: a spiky yellow star with an inked outline
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const r = i % 2 ? 26 : 60;
      const a = (i / 16) * Math.PI * 2;
      g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = "#ffd23f";
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = "#1a1a1a";
    g.stroke();
    g.beginPath();
    g.arc(64, 64, 18, 0, Math.PI * 2);
    g.fillStyle = "#fff8d0";
    g.fill();
  } else if (kind === "slash") {
    // White crescent swipe with an inked edge
    g.beginPath();
    g.arc(64, 90, 58, Math.PI * 1.15, Math.PI * 1.85);
    g.arc(64, 108, 52, Math.PI * 1.8, Math.PI * 1.2, true);
    g.closePath();
    g.fillStyle = "#ffffff";
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = "#1a1a1a";
    g.stroke();
  } else {
    g.beginPath();
    g.arc(64, 64, 40, 0, Math.PI * 2);
    g.fillStyle = "#ffffff";
    g.fill();
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  spriteTextures.set(kind, t);
  return t;
}

function sprite(kind: "flash" | "slash" | "spark", color = 0xffffff) {
  return new THREE.Sprite(
    new THREE.SpriteMaterial({ map: spriteTexture(kind), color, transparent: true, depthWrite: false }),
  );
}

/** Muzzle flash with a light pulse and a tracer from `from` to `to`. Big = shotgun. */
export function gunshot(scene: THREE.Scene, from: THREE.Vector3, to: THREE.Vector3, big = false): Tween {
  const dir = to.clone().sub(from).setY(0).normalize();
  const muzzle = from.clone().addScaledVector(dir, 0.3).setY(0.5);
  const flash = sprite("flash");
  flash.position.copy(muzzle);
  flash.material.rotation = Math.random() * Math.PI;
  const light = new THREE.PointLight(0xffc040, big ? 14 : 8, 3);
  light.position.copy(muzzle);
  const end = to.clone().setY(0.45);
  const tracers: THREE.Line[] = [];
  for (let i = 0; i < (big ? 3 : 1); i++) {
    const spreadEnd = end.clone().add(new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar((i - (big ? 1 : 0)) * 0.18));
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([muzzle, spreadEnd]),
      new THREE.LineBasicMaterial({ color: 0xfff1a8, transparent: true }),
    );
    tracers.push(line);
  }
  scene.add(flash, light, ...tracers);
  let t = 0;
  const dur = 0.18;
  return (dt) => {
    t += dt;
    const k = Math.min(t / dur, 1);
    flash.scale.setScalar((big ? 0.7 : 0.45) * (0.6 + k * 0.6));
    flash.material.opacity = 1 - k;
    light.intensity = (big ? 14 : 8) * (1 - k);
    for (const l of tracers) (l.material as THREE.LineBasicMaterial).opacity = 1 - k;
    if (k < 1) return true;
    scene.remove(flash, light, ...tracers);
    for (const l of tracers) l.geometry.dispose();
    return false;
  };
}

/** A melee swipe over `at`; `miss` sends it wide. */
export function slash(scene: THREE.Scene, at: THREE.Vector3, miss = false): Tween {
  const s = sprite("slash");
  s.position.copy(at).setY(0.5);
  if (miss) s.position.x += 0.35;
  s.material.rotation = -0.6 + Math.random() * 0.4;
  scene.add(s);
  let t = 0;
  return (dt) => {
    t += dt;
    const k = Math.min(t / 0.25, 1);
    s.scale.setScalar(0.4 + k * 0.4);
    s.material.rotation += dt * 6;
    s.material.opacity = 1 - k * k;
    if (k < 1) return true;
    scene.remove(s);
    return false;
  };
}

/** Celebration burst of coloured paper flying up and drifting down. */
export function confetti(scene: THREE.Scene, at: THREE.Vector3, count = 60, colors = [0xe53935, 0x1e88e5, 0x43a047, 0xfdd835, 0x8e24aa]): Tween {
  const geo = new THREE.PlaneGeometry(0.06, 0.1);
  const bits = Array.from({ length: count }, (_, i) => {
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: colors[i % colors.length], side: THREE.DoubleSide, transparent: true }),
    );
    m.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.6, (Math.random() - 0.5) * 0.4));
    const v = new THREE.Vector3((Math.random() - 0.5) * 3, 3 + Math.random() * 3, (Math.random() - 0.3) * 2.5);
    const spin = new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10);
    scene.add(m);
    return { m, v, spin };
  });
  let t = 0;
  return (dt) => {
    t += dt;
    for (const b of bits) {
      b.v.y -= 7 * dt;
      b.v.multiplyScalar(1 - dt * 1.5); // air drag, so the paper drifts
      b.m.position.addScaledVector(b.v, dt);
      if (b.m.position.y < 0.01) b.m.position.y = 0.01;
      b.m.rotation.x += b.spin.x * dt;
      b.m.rotation.y += b.spin.y * dt;
      if (t > 2) (b.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - (t - 2));
    }
    if (t < 3) return true;
    for (const b of bits) {
      scene.remove(b.m);
      (b.m.material as THREE.Material).dispose();
    }
    geo.dispose();
    return false;
  };
}

// ----------------------------------------------------------------- vehicles

/** Simple toy-like 3D vehicle per card, pointing along +z. Replaced by nothing until vehicle art exists. */
export function vehicleModel(key: string): THREE.Group {
  const g = new THREE.Group();
  const spec: Record<string, { color: number; len: number; wid: number; h: number; wheels: 2 | 4 }> = {
    motorcycle: { color: 0x37474f, len: 0.55, wid: 0.12, h: 0.12, wheels: 2 },
    bicycle: { color: 0x26a69a, len: 0.5, wid: 0.06, h: 0.06, wheels: 2 },
    buggy: { color: 0xf9a825, len: 0.6, wid: 0.4, h: 0.12, wheels: 4 },
    tractor: { color: 0x2e7d32, len: 0.62, wid: 0.42, h: 0.28, wheels: 4 },
    pickup: { color: 0x1565c0, len: 0.8, wid: 0.44, h: 0.2, wheels: 4 },
  };
  const s = spec[key] ?? spec.buggy;
  const mat = new THREE.MeshStandardMaterial({ color: s.color, roughness: 0.5 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(s.wid, s.h, s.len), mat);
  body.position.y = 0.1 + s.h / 2;
  body.castShadow = true;
  g.add(body);
  const r = key === "tractor" ? 0.14 : 0.09;
  const wheelGeo = new THREE.CylinderGeometry(r, r, 0.06, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const spots: [number, number][] =
    s.wheels === 2 ? [[0, s.len / 2 - 0.05], [0, -s.len / 2 + 0.05]] : [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x, z]) => [(x * (s.wid + 0.06)) / 2, (z * s.len) / 2.6]);
  for (const [x, z] of spots) {
    const w = new THREE.Mesh(wheelGeo, tyre);
    w.position.set(x, r, z);
    w.name = "wheel";
    w.castShadow = true;
    g.add(w);
  }
  if (key === "pickup" || key === "buggy" || key === "tractor") {
    const cab = new THREE.Mesh(new THREE.BoxGeometry(s.wid * 0.85, 0.16, s.len * 0.35), mat);
    cab.position.set(0, body.position.y + s.h / 2 + 0.08, s.len * 0.12);
    cab.castShadow = true;
    g.add(cab);
  }
  return g;
}
