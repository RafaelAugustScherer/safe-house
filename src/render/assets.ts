import * as THREE from "three";

const loader = new THREE.TextureLoader();
const cache = new Map<string, Promise<THREE.Texture | null>>();

/**
 * Loads public/assets/<path>. Resolves null when the file does not exist yet,
 * so callers can keep their placeholder geometry.
 */
export function texture(path: string): Promise<THREE.Texture | null> {
  let p = cache.get(path);
  if (!p) {
    p = new Promise((resolve) => {
      loader.load(
        `${import.meta.env.BASE_URL}assets/${path}`,
        (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = 4;
          resolve(t);
        },
        undefined,
        () => resolve(null),
      );
    });
    cache.set(path, p);
  }
  return p;
}

/** Image URL for DOM use, or null when the asset is missing. */
export async function imageUrl(path: string): Promise<string | null> {
  return (await texture(path)) ? `${import.meta.env.BASE_URL}assets/${path}` : null;
}
