# Safe House

An online version of **Safe House**, a zombie-survival board game created by Igor Gabriel,
Lucas Rosa, Marcos Nogueira, Rafael Scherer and Uéslei Suptitz at IFSul (Câmpus Sapiranga).

Reach the Safe House alive, and help the other survivors along the way: the survivor who
arrives with the most **help points** wins.

- **Rules source:** `Safe House - Board Game traduzido.pdf` (the PDF always wins).
- **Stack:** TypeScript, [Three.js](https://threejs.org) for the 3D board, Firebase Realtime
  Database for multiplayer (free Spark plan, no game server), Vite, Vitest.

## How multiplayer works

Each room lives at `rooms/{id}` in the Realtime Database. The player who acts runs the rules
engine (`src/engine`) in their browser and commits the new state in a database transaction,
so simultaneous actions can't overwrite each other. Everyone else just renders the new state.
`database.rules.json` only lets room members write to a room.

## Development

```bash
npm install
npm test            # rules engine tests, including 300 simulated games
npm run dev         # http://localhost:5173 against the real Firebase project
```

To play locally without touching the real project, run the Firebase emulators (needs Java 21+)
and point the app at them:

```bash
npm run emulators                       # terminal 1
VITE_USE_EMULATOR=true npm run dev      # terminal 2, open two browser windows
```

## Firebase setup (once)

1. In the Firebase console for `safe-house-app` (or your own project, see `.env.example`):
   enable **Authentication → Anonymous**, and create a **Realtime Database**.
2. `npx firebase login`, then `npm run deploy` (builds and deploys Hosting + database rules).

## Art

All pictures are loaded from `public/assets/` and the game draws 3D placeholders for any file
that is missing. The full list of expected files (names, sizes, contents) is in
[`docs/asset-list.md`](docs/asset-list.md).

## Project layout

| Path | What |
|---|---|
| `src/engine/board.ts` | Board layout: 9 × 12 spaces, Safe House at the top, zombies, hordes, boxes, tents |
| `src/engine/cards.ts` | The 40 cards (13 items, 22 weapons, 5 vehicles) and their numbers |
| `src/engine/engine.ts` | The rules, as a pure `apply(state, action)` function |
| `src/net/` | Firebase sign-in and room sync |
| `src/render/scene.ts` | Three.js board, pieces and highlights |
| `src/ui/` | Home screen, lobby, game HUD, all text (`i18n.ts`) |
