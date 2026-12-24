# Safe House: asset list for the art thread

The game is a 3D tabletop in Three.js. Every image below is shown as a texture
(a flat standee, a card face, or a backdrop). Until a file exists the game draws
a placeholder, so assets can arrive in any order.

**Where files go:** `public/assets/<folder>/<file>.png` in the repository
(branch `claude/project-thread-0t88tn` until the base PR merges).

**Format:** PNG. Sizes below are the target; any image at that aspect ratio works.

**Transparency:** standees (survivors, zombies, horde, box, tents) need a
transparent background. If Flux 2 cannot output alpha, generate on a flat
solid background and remove it (e.g. `rembg`) before saving.

Style is not decided yet: ask Rafael (e.g. gritty painted, comic, low-poly-ish).
Keep one style across all files.

## Board and scene (folder `board/`)
| File | Size | What it is |
|---|---|---|
| `ground.png` | 1024x1024, **seamless tileable** | Top-down ground for the board squares: cracked asphalt / dirt / dead grass, no objects |
| `safe-house.png` | 2048x768 | The Safe House seen from the front: fortified building at the top edge of the board, warm lights, barricades |
| `start-line.png` | 2048x256 | Strip at the bottom edge where survivors start: broken fence / roadblock, seen from above |
| `backdrop.png` | 1920x1080 | Night sky / ruined city horizon behind the table |

## Standees (folder `pieces/`, transparent background, full body, facing camera)
| File | Size | What it is |
|---|---|---|
| `survivor-1.png` .. `survivor-5.png` | 512x768 | Five distinct survivors. Player colours in order: red, blue, green, yellow, purple; each wears a clear accent of that colour |
| `zombie.png` | 512x768 | A single zombie |
| `horde.png` | 768x768 | A tight crowd of zombies (the Zombie Horde) |
| `box.png` | 512x512 | Wooden supply crate, closed |
| `box-open.png` | 512x512 | Same crate, opened / looted |
| `tent.png` | 512x512 | Camping / military tent (searchable) |
| `red-tent.png` | 512x512 | Large red medical tent, the centrepiece of the board |

On the board, crates and tents are drawn as 3D models built in code (`src/render/props.ts`, cel shading with ink outlines), so these four pictures are not used there; they are kept as the reference the models follow.

## Cards (folder `cards/`, portrait 768x1024, illustration only, no text; the game adds the frame, name and rules text)
Items (green deck): `firstAid.png`, `crowbar.png`, `walkie.png`, `backpack.png`, `map.png`

Weapons (red deck): `glock.png` (Glock-18), `ak47.png` (AK-47), `m1.png` (M1 rifle),
`shotgun.png`, `chainsaw.png`, `survivalKnife.png`, `shovel.png`, `bat.png` (baseball bat),
`kitchenKnife.png`, `axe.png` (machado), `machete.png`

Vehicles (blue deck): `motorcycle.png`, `bicycle.png`, `buggy.png`, `tractor.png`, `pickup.png`

Card backs: `back-item.png` (green), `back-weapon.png` (red), `back-vehicle.png` (blue)

## UI (folder `ui/`)
| File | Size | What it is |
|---|---|---|
| `title.png` | 1920x1080 | Title / lobby screen key art, room on the left third for menus |
| `logo.png` | 1024x512, transparent | "SAFE HOUSE" logo |

Total: 4 board + 11 pieces + 24 cards + 2 UI = 41 images.
