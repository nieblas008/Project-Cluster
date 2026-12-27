# Install it on a server

One machine runs everything: the app, Postgres, LiveKit and Caddy.

**Not tried on a public server yet.** CI builds the image and starts the app, Postgres and Caddy with these same files on each change. LiveKit was checked by itself, because it needs a public address. The first real installation may still find something to adjust.

## You need

- A server with Linux, 2 vCPU, 4 GB of memory, a public address and Docker.
- Two names that point to it, such as `office.example.com` and `calls.example.com`.
- These ports open: 80 and 443 (TCP) for the site, 7881 (TCP) and 7882 to 7885 (UDP) for audio and video.

Keep 7880 closed to the outside. If a firewall runs on the server itself, let the containers reach that port. With `ufw`: `ufw allow from 172.16.0.0/12 to any port 7880 proto tcp`.

## Install

```sh
git clone https://github.com/nieblas008/Project-Cluster.git && cd Project-Cluster
infra/new-env.sh office.example.com calls.example.com
docker compose -f infra/docker-compose.yml --env-file .env up -d --build
```

Open your address and create your account and your office. Then close the door to strangers: set `OPEN_SIGNUP=false` in `.env` and run the last command again. From then on people join with the links you give them.

Keep a copy of `.env` outside the server.

## Update

```sh
git pull && docker compose -f infra/docker-compose.yml --env-file .env up -d --build
```

The app brings the database up to date when it starts. Make a backup first.

## Backups

```sh
docker compose -f infra/docker-compose.yml --env-file .env exec -T db pg_dump -U cluster -Fc cluster > cluster-$(date +%F).dump
```

Run it every night with `cron` and copy the file somewhere else. To bring one back into an empty office:

```sh
docker compose -f infra/docker-compose.yml --env-file .env exec -T db pg_restore -U cluster -d cluster --clean --if-exists < cluster-2027-01-04.dump
```

## When something fails

- **No audio or video for anybody.** Look at `docker compose -f infra/docker-compose.yml --env-file .env logs livekit`. The usual reasons are a closed port or a name that does not point to the server.
- **No audio or video for one person.** Some company networks only allow web traffic. LiveKit can pass through TLS on port 443 of another address, which this installation does not include.
- **"The connection was lost" again and again.** The address in the browser has to be the one in `APP_DOMAIN`, letter by letter.

## Settings

| Variable | What for |
| --- | --- |
| `APP_URL` | The address people open. Sockets from any other are refused |
| `DATABASE_URL` | Any Postgres 15 or later |
| `AUTH_SECRET` | Signs sessions and tickets. At least 32 characters. Changing it signs everybody out |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | The media server. Without them the office works with no audio or video |
| `LIVEKIT_INTERNAL_URL` | How the app reaches LiveKit, when it differs from how browsers do |
| `OPEN_SIGNUP` | `true` lets anybody create an account |
| `TRUST_PROXY` | How many proxies stand before the app. 1 with Caddy, 0 with none |
