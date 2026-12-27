# Work on the code

```sh
npm install
cp .env.example .env
docker compose -f infra/docker-compose.dev.yml up -d   # Postgres and LiveKit
npm run dev                                            # http://localhost:5173
```

Two people are the minimum to see anything interesting. Use two browsers or a private window.

## Checks

| Command | What it does |
| --- | --- |
| `npm run lint` | Style and common mistakes, with Biome. `npm run format` fixes what it can |
| `npm run typecheck` | Types of the four packages |
| `npm run check:features` | Each feature has a source, a phase, and a state or a task |
| `npm test` | Rules of the map and conversations, and the real server with a real Postgres and real clients |
| `npm run test:e2e` | The production build in real browsers, with real calls through LiveKit. Run `npm run build` first |

`npm test` uses `TEST_DATABASE_URL` (by default `postgres://cluster@localhost:5433/postgres`) and makes a database for each file. With the services of the compose file:

```sh
TEST_DATABASE_URL=postgres://cluster:cluster@localhost:5432/postgres npm test
npx playwright install chromium && npm run build && npm run test:e2e
```

The browser tests measure what arrives: packets, energy of the sound, frames of video and volume. That is how they prove that nobody outside a locked room hears it. They use port 2567, so stop the server of `npm run dev` before.

`node scripts/load.mjs 100 10` fills an office of a running server with people who walk.

## Where to change things

- **A new action in the office:** its message in `packages/shared/src/protocol.ts`, what it does in `OfficeRoom.ts`, and what people see in `apps/web/src/office/events.ts`.
- **Who may do what:** `packages/shared/src/permissions.ts`.
- **Furniture, styles and avatars:** `apps/web/src/art`.
- **Texts:** `apps/web/src/lib/texts.es.ts` and `texts.en.ts`. A missing one does not compile.
- **The database:** edit `apps/server/src/db/schema.ts` and run `npm run db:generate`. The server applies migrations when it starts.
- **State of a feature:** `docs/features/coverage.json`, and then `npm run docs:features`.
