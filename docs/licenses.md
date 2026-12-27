# Licenses

Cluster is GPL-3.0-only. Everything it includes allows that.

## Art, sound and texts

| What | Where it comes from | License |
| --- | --- | --- |
| Maps, furniture, avatars, kart, icons and logo | Drawn by the code of this repository (`apps/web/src/art`, `apps/web/src/ui/icons.tsx`) | GPL-3.0, own work |
| Sounds and applause | Made by code (`apps/web/src/lib/sounds.ts`) | GPL-3.0, own work |
| Names of rooms, templates and all texts | Written for this project | GPL-3.0, own work |
| Emoji in reactions and statuses | The font of each device. None is included | |
| [Pixelify Sans](https://github.com/eifetx/Pixelify-Sans) | `@fontsource-variable/pixelify-sans` | OFL-1.1 |
| [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) | `@fontsource-variable/atkinson-hyperlegible-next` | OFL-1.1 |

There are no images, maps, sounds or texts from Gather or from any other virtual office.

## Libraries in the browser

| Library | License |
| --- | --- |
| React, React DOM | MIT |
| Zustand | MIT |
| Colyseus SDK | MIT |
| LiveKit client | Apache-2.0 |
| Zod | MIT |

## Libraries on the server

| Library | License |
| --- | --- |
| Colyseus | MIT |
| Better Auth | MIT |
| Drizzle ORM | Apache-2.0 |
| Express, Helmet, pg, Zod | MIT |
| LiveKit server SDK | Apache-2.0 |

What these libraries bring with them is MIT, ISC, BSD, 0BSD or Apache-2.0.

## Services that run next to it

| Service | License |
| --- | --- |
| LiveKit server | Apache-2.0 |
| PostgreSQL | PostgreSQL |
| Caddy | Apache-2.0 |

## Known issue

`drizzle-kit`, which only writes migrations on the computer of whoever develops, brings an old `esbuild` with a [moderate advisory](https://github.com/advisories/GHSA-67mh-4wv8-2f99). The Docker image does not include it.
