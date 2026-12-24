import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { MAX_ARENA, MIN_ARENA, PhysicsDice } from "./physicsDice";

// The die faces are drawn on a canvas, which the test runner doesn't have
vi.mock("./dice", async (original) => ({
  ...(await original<object>()),
  faceMaterials: () => Array.from({ length: 6 }, () => new THREE.MeshStandardMaterial()),
}));

const center = new THREE.Vector3(0.3, 0, -1);
const camera = new THREE.Vector3(0, 10, 12);

function throwDice(dice: PhysicsDice, radius: number) {
  let landed: { values: number[]; replay: string } | null = null;
  dice.hold(2, { center, radius }, camera, (values, replay) => (landed = { values, replay }));
  dice.autoThrow();
  for (let i = 0; i < 9 * 60 && !landed; i++) dice.update(1 / 60);
  return landed as { values: number[]; replay: string } | null;
}

describe("dice ring", () => {
  it.each([MIN_ARENA, MAX_ARENA])("keeps thrown dice inside a ring of %s spaces", (radius) => {
    const dice = new PhysicsDice(new THREE.Scene());
    for (let n = 0; n < 30; n++) {
      const landed = throwDice(dice, radius);
      expect(landed?.values.every((v) => v >= 1 && v <= 6)).toBe(true);
      for (const frame of landed!.replay.split(";").map((f) => f.split(",").map(Number)))
        for (let o = 0; o < frame.length; o += 7) expect(Math.hypot(frame[o], frame[o + 2]) / 1000).toBeLessThan(radius);
    }
  });

  it("replays a throw from a big ring inside a small one without the dice overlapping", () => {
    const scene = new THREE.Scene();
    const dice = new PhysicsDice(scene);
    for (let n = 0; n < 30; n++) {
      const { replay } = throwDice(dice, MAX_ARENA)!;
      let ended = false;
      dice.play(replay, { center, radius: MIN_ARENA }, () => (ended = true));
      for (let i = 0; i < 9 * 30 && !ended; i++) {
        dice.update(1 / 30);
        const [a, b] = dice.group.children.filter((c) => (c as THREE.Mesh).castShadow);
        for (const die of [a, b]) expect(Math.hypot(die.position.x - center.x, die.position.z - center.z)).toBeLessThan(MIN_ARENA);
        expect(a.position.distanceTo(b.position)).toBeGreaterThan(0.45 * a.scale.x);
      }
      expect(ended).toBe(true);
    }
  });
});
