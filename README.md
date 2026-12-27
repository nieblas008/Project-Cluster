# Project-Cluster

My own little version of the popular gather.town website so I can use this with my cool coworkers.

Cluster is an office in the browser. You walk up to somebody, you hear each other, and the conversation ends when you leave. It is free software and runs on one server of your own.

![The office](docs/images/office.png)

## What it does today

- A 2D office to walk around, with meeting rooms, team areas, open desks and private ones, in four styles.
- Audio and video with whoever is close. Volume drops with distance, and nearby conversations can be joined, silenced or left out.
- Any conversation can be locked, in a room or in the middle of the hallway. Everybody else knocks.
- Several shared screens at once, a meeting view, raised hands, reactions and a chat that clears when people leave.
- Wave, invite, ask to meet, follow, statuses, your own desk, and a search window for people and places.
- Guests come in with a link, without an account, for 12 hours, when somebody opens the door for them.
- Spanish and English, light and dark, keyboard and touch.

[docs/features.md](docs/features.md) lists all 218 features we are after and the state of each one, and [docs/plan.md](docs/plan.md) says in which order they come.

## Try it on your computer

You need Node 22 or later and Docker.

```sh
npm install
cp .env.example .env
docker compose -f infra/docker-compose.dev.yml up -d
npm run dev
```

Open http://localhost:5173, create an account and an office, and open a second browser to have some company.

## Documentation

- [How it works](docs/architecture.md)
- [Why these tools, and why not Vercel or Supabase](docs/decisions/0001-tools.md)
- [Install it on a server](docs/deploy.md)
- [Work on the code](docs/development.md)
- [Licenses of everything we use](docs/licenses.md)

## License

[GPL-3.0](LICENSE). Cluster is an independent project, with no relation to Gather Presence, Inc.
