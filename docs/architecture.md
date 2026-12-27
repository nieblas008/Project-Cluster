# How it works

```
browser ──https──▶ Caddy ──▶ app (one Node process) ──▶ Postgres
   │                             │  ▲
   │                    tokens, kicks│  │webhook: who joined which call
   └──audio and video──▶ LiveKit ◀───┘  │
                             └──────────┘
```

- **`packages/shared`** holds the rules both sides need: the map, collisions, paths, who talks to whom, permissions and the messages. It has no dependencies on the browser or the server, so it is quick to test.
- **`apps/server`** is Express for the API, Better Auth for accounts, Colyseus for the live office and Drizzle on Postgres for what has to last.
- **`apps/web`** is React for the screens and a plain canvas for the office. All the art is drawn by code in `src/art`.

## The live office

Each workspace is one Colyseus room (`OfficeRoom`). What everybody may see (positions, statuses, locks, desks) is synchronized state. Anything private (chats, tokens, requests) goes as a message to the people it is for, and never enters the state.

The browser moves its own avatar at once and sends each step. The server accepts it only when it goes to a free neighboring tile, within the allowed speed, and not through a lock. If it says no, it sends the right position back.

One person has one place. A second tab takes over from the first.

## Privacy of conversations

A **group** is the set of people who may share a call. `groupOf` in `packages/shared/src/conversation.ts` decides it: a meeting room, a private desk and a locked conversation are groups of their own, and everybody on the open floor shares one.

The server gives each person a LiveKit token for the call of their current group and no other. When they leave the group, the server takes them out of the call. Call names change every time a group empties, and LiveKit reports every person who joins, so a token that was copied or kept is useless: the office throws out whoever does not belong.

**On the open floor, distance is a matter of comfort and not of secrecy.** The browser decides who to listen to there, so somebody with a modified browser could hear the whole open floor. For anything private, go into a room or lock the conversation. Then the audio does not reach anybody else.

## Calls

`apps/web/src/office/media.ts` keeps the microphone, camera and screen open while people move, and publishes them again in the call of the new group. It subscribes to audio only within earshot and to video only inside the same conversation, so an office with many people does not mean many downloads.

An announcement is a second call that everybody listens to and only the announcer can speak in.

## Accounts, guests and limits

- Sessions are cookies of Better Auth. Passwords have at least 10 characters. With `OPEN_SIGNUP=false` only people with an invitation can create an account.
- To enter the office, the API gives a ticket that lasts 60 seconds. The room reads role and access from the database again, in case they just changed.
- A guest pass is a random token, stored hashed, that lasts 12 hours and stops working when somebody ends the visit or an administrator closes the office to guests.
- Other sites cannot open a socket or call the API in somebody's name: sockets check the origin, the API only takes JSON, and no answer allows other origins.
- Sign-in, invitations, check-ins and messages have limits.

## What it can take

Measured with `scripts/load.mjs`: 100 people who never stop walking use about 6% of one processor core of the app and 10 KB/s each. An office holds up to 250 people. Calls are what costs: plan the server around LiveKit and its bandwidth.

The app is a single process on purpose. When the network of somebody fails for less than 20 seconds, they keep their place. When the server restarts, everybody goes back in by themselves, at their desk or the entrance, with the microphone and the camera off.
