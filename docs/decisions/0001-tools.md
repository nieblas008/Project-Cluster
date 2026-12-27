# 1. Tools, and why not Vercel or Supabase

December 2026. Accepted.

## What the office needs

1. A connection for each person that stays open all day.
2. One place that decides where everybody is and which doors are locked.
3. Audio and video between groups that change every few seconds.
4. A bill that a small team can predict, and little work for whoever runs it alone.
5. Open source whenever possible.

## Decision

| Part | Tool | License |
| --- | --- | --- |
| Live office | Colyseus | MIT |
| Audio and video | LiveKit, on our own server | Apache-2.0 |
| Accounts | Better Auth | MIT |
| Data | Postgres and Drizzle | PostgreSQL, Apache-2.0 |
| Site | React, Vite and a canvas | MIT |
| Certificates and proxy | Caddy | Apache-2.0 |
| Server | One machine with Docker Compose | |

A server with 2 vCPU and 4 GB costs about 20 USD or EUR a month at [Hetzner, DigitalOcean or similar](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/) (seen in December 2026).

## Compared with Vercel and Supabase

| Need | This decision | Vercel | Supabase |
| --- | --- | --- | --- |
| Connections open all day | Yes, no time limit | [Functions accept WebSockets](https://vercel.com/docs/functions/websockets), and close them at the [maximum duration](https://vercel.com/docs/functions/limitations): 300 seconds on Hobby. The office would reconnect every five minutes | Yes, with Realtime |
| One place that decides | One process owns each office | Each connection may land on another instance, so it needs Redis or another store to agree | Broadcast passes messages along and does not check them. Checking each step needs a function or a query |
| Messages while people walk | Included | Included, but memory is billed while connections stay open | [Each message counts once for the sender and once for each receiver](https://supabase.com/docs/guides/realtime/pricing). Ten people walking produce hundreds each second. Free allows [100 a second](https://supabase.com/docs/guides/realtime/limits) and 2 million a month |
| Audio and video | LiveKit on the same server | Not offered. It would need LiveKit Cloud or another service | Not offered |
| Price for a small team | Fixed, around 20 a month | Pro is 20 USD a month per seat, plus use, plus the video service | Pro is 25 USD a month, plus messages over 5 million, plus the video service |
| Work to run it | Ours: updates, backups and watching the server | Almost none | Almost none |
| Open source | Everything | No | Yes, though running all of Supabase yourself is more work than this |

**Vercel** is the best place for a site made of pages, and it is not made for a room that has to stay in memory. It could serve the plain files of `apps/web/dist` one day, with the app and the calls still on their own server. It would add a second place to look after and no real gain at this size.

**Supabase** gives a very good Postgres with accounts and storage. Its weak spot here is the live part, which is most of the product: no referee for steps and locks, and a price for each message. The database is plain Postgres, so `DATABASE_URL` can point to Supabase if keeping backups by hand becomes a burden.

## What we give up

- Somebody has to apply updates and keep backups. [The guide](../deploy.md) keeps both down to one command.
- One server means one place that can fail. For a team office, a restart of a few seconds is fine.
- No ready-made dashboard for data. `psql` or any Postgres client does the job.

## Other options we looked at

- **WorkAdventure** already does much of this. Its license is AGPL-3.0 with the Commons Clause, which is not open source and does not fit with the GPL-3.0 of this project.
- **LiveKit Cloud** has a free tier of 5,000 minutes of connection a month. Eight people for two hours a day use that in about a week. The same code works with it by changing three variables.
- **Phaser** for the map. The office is one picture with a few dozen figures on top, and a plain canvas draws it with less code and a download that is several times smaller.
- **Yjs and Liveblocks** are made for documents that several people edit. Here one referee is simpler. Yjs may come back with the whiteboard.
