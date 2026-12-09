# Last Plane Out

20 minutes, one plane, one seat, rising water. Browser-based 3D multiplayer for 5-6 friends.

## Run it

```bash
pnpm install        # needs pnpm 10+
pnpm dev            # server on :2567, client on :5173
```

Open http://localhost:5173 in two or more tabs, join, and press **Start match** in the first tab.

## Layout

| Folder   | What it is                                                         |
| -------- | ------------------------------------------------------------------ |
| `shared` | Constants, Zod message schemas, and types used by both sides       |
| `server` | Colyseus room. Owns every secret (parts, holdings, bids, the dud)  |
| `client` | React + R3F scene and the HUD. Only ever sees its filtered view    |

## Rules baked in

- Server sends `public` (same for all) and `private` (per player). Secrets never go in `public`.
- Nobody is eliminated or voted out. Sabotage targets the plane only.
- Tuning knobs live in `shared/src/constants.ts` (claim weights, flood times, phase times).

## Next steps

1. Installs take 30-45 s in public (TODO in `IslandRoom.ts`).
2. Sabotage, whisper, verify, and deal messages.
3. Reconnection (`allowReconnection`) during a match.
4. Real water shader, voxel characters, and the plane model.
