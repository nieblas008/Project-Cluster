# Plan

<!-- Written by scripts/plan-doc.mjs. Change docs/features/tasks.psv and run `npm run docs:features`. -->

Every feature of [the list](features.md) is in phase 1 or in exactly one of these tasks. `npm run check:features` fails when one is left out. Sizes are S, M and L.

## Phase 1: A living office

Walk in, find people, talk, meet and lock the door. This is what the code does today.

## Phase 2: Chat, editing and floors

Conversations that stay, an editor to shape the office, and more than one floor.

| Task | Covers | Size |
| --- | --- | --- |
| **C2-01** Persist channels, DMs and threads in Postgres with per-conversation permissions | Public and private channels; Direct and group messages; Thread replies | L |
| **C2-02** Reactions, mentions, Markdown, emoji and drafts in chat | Emoji reactions to messages; @person and #channel mentions; Markdown and code formatting; Emoji search with :; Drafts | M |
| **C2-03** File attachments with size limit and permissions | File attachments | M |
| **C2-04** Message search with filters | Search all messages with filters | M |
| **C2-05** Activity feed, mark all read and notification preferences | Activity feed and mark all as read; Preferences per notification type | M |
| **C2-06** Disable chat types and typing bubbles | Disable chat types (admin); Chat bubbles and typing indicators on the map | S |
| **C2-10** Floor plan editor: rooms, areas and desks | Floor plan editor (Studio): rooms, areas and desks; Copy, paste, undo and redo in the editor; Publish changes when ready | XL |
| **C2-11** Object decorator with catalog, color and rotation | Edit walls and floors in many colors; Decorator with object catalog, color and rotation; Decorate your desk | L |
| **C2-12** Switch templates and upload custom objects | Switch templates at any time; Upload custom objects | M |
| **C2-13** Multiple floors, portals and password doors | Multiple floors: create, duplicate, delete, set default; Go to a person or meeting on another floor; Password door; Portals and doors between maps | L |
| **C2-14** Area rules: silent, capacity and role access | Silent zones on the map; Maximum people per area; Areas restricted by tag or role | M |
| **C2-20** Desk manager and moving desks with decorations | Move your desk with its decorations; Desk manager: assign and reserve by email | M |
| **C2-21** Desk notes and gifts, and objects with the X key | Interact with nearby objects (X key or click); Leave a note or gift on someone's desk | S |
| **C2-22** Profile, return date, back-at countdown and live avatar | Profile with bio and team role; Return date for multi-day absences; "Back at" countdown; Avatar showing your live video | M |
| **C2-30** Invite by email, boot from room, kick and ban | Invite by email; Boot someone who overstays in your room; Kick and ban by account or IP | M |
| **C2-31** Delete the workspace with confirmation | Delete the workspace | S |
| **C2-32** Install as a web app | Install as a web app (PWA) | S |

## Phase 3: Full meetings

The calendar, recording, notes, whiteboards, virtual backgrounds and work sessions.

| Task | Covers | Size |
| --- | --- | --- |
| **C3-01** Connect Google Calendar, day agenda and reminders | Connect Google Calendar and see the day; Reminder before and at meeting time; One-click join that walks you to the room; Day preview and meeting countdown | L |
| **C3-02** Schedule with a room by capacity and direct entry for attendees | Schedule meetings from the office; Auto-pick a room by capacity or book a private desk; Event attendees enter a locked room automatically | L |
| **C3-10** Recording with LiveKit Egress and download | Record meetings and download the video; Notification when recording or notes are ready | L |
| **C3-11** Transcription with self-hosted Whisper, captions and AI notes | Full transcript; AI notes: summary and action items; Live closed captions | XL |
| **C3-20** Coworking sessions: Focused, Pomodoro, Freeform and cameras on | Coworking sessions: Focused, Pomodoro, Freeform; Choose who to notify and list sessions in the panel; Focus rooms with cameras on and mics off | M |
| **C3-21** Virtual backgrounds, active speaker and screen annotation | Virtual backgrounds and blur; Annotate a shared screen; Active speaker mode | L |
| **C3-22** Hand queue, whisper, breakouts and kept meeting chat | Whisper: limit your voice to people next to you; Raised hand queue and giving the floor; Breakout rooms; Keep the meeting chat if you want | L |
| **C3-23** Load test up to 100 people in a call | Calls of up to 100 people | M |
| **C3-30** Excalidraw whiteboard saved per object | Persistent interactive whiteboard | L |
| **C3-31** Objects that open pages, games, YouTube, signs and zone sound | Web games inside the office; Embed any web page in an object; Open or remove interactive objects from a meeting; YouTube TV in the office; Ambient sound per zone; Signs with links and documents per area | L |
| **C3-32** Gong and shared room music | Shared background music in the room (3 playlists); Gong that alerts nearby people | S |
| **C3-33** Floating mini mode and performance modes | Mini mode in a floating window; Performance modes and automatic adjustment | M |

## Phase 4: Integrations and data

A public API, connections with other tools, statistics, single sign-on and data policies.

| Task | Covers | Size |
| --- | --- | --- |
| **C4-01** Public API, signed webhooks and MCP server | Public API and signed webhooks with OpenAPI; MCP server for AI tools | L |
| **C4-02** Smart objects with activity feed | Webhook smart objects (light, inbox, monitor); Activity feed per smart object | M |
| **C4-03** GitHub: PRs per person, per team and dock | GitHub: PR icon and list per person and team; GitHub Dock: object with recent PRs | L |
| **C4-04** Spotify, Slack, Zapier, Figma, Miro and Google Docs | Spotify: now playing; Slack; Zapier, Figma, Miro and Google Docs in the office | L |
| **C4-10** Smart status, auto-busy and profile card with agenda | Smart status from calendar events; Auto-busy for external meetings; Profile card with upcoming meetings | M |
| **C4-11** Outlook, Chrome extension and booking page | Connect Outlook; Chrome extension that adds the room to an event; Booking page for external people (Calendly-like) | XL |
| **C4-20** Team, room and member metrics with privacy | Usage insights for the team and per member; Per-room metrics with CSV export; Pseudonymized metrics and automatic deletion | L |
| **C4-21** Single sign-on and upgrade by domain | Automatic upgrade by email domain; SAML and OIDC single sign-on | L |
| **C4-22** Chat retention, visitors, privacy notice and disk encryption | Chat retention and export; Encryption in transit and at rest; Visitor log with consent; Per-workspace privacy policy | M |
| **C4-23** Onboarding, issue reports and physical office tag | Onboarding milestones for new members; Report an issue from the menu; Physical office tag for hybrid teams | S |

## Phase 5: Desktop, phone and extras

Desktop and phone apps, events, an assistant, games and the long tail.

| Task | Covers | Size |
| --- | --- | --- |
| **C5-01** Desktop app with Tauri and active app status | Show the app you are using; Mac and Windows desktop app; OS menu bar preview | XL |
| **C5-02** Mobile app | Phone icon for people on mobile; Mobile app: meetings, chat and schedule | XL |
| **C5-10** Theater with stage, curtain, rows, open mic and polls | Theater: stage, audience and audible reactions; Backstage and curtain control; Open mic and Q&A turns; Rows that whisper privately during a talk; Walk-on and exit music for speakers; Polls in meetings | XL |
| **C5-11** Events: page, board, agenda and random pairs | Event landing page; Information board with pinned and live announcements; Event session agenda; Speed networking with random pairs | L |
| **C5-20** More objects, seasonal art, pets and original costumes | Seasonal costumes and clothing; Over 400 objects; Seasonal objects; Pets | XL |
| **C5-21** Tiled maps, white label, photos and shelf | Upload custom maps; Personal shelf with pictures, books and awards; Own photos in the office and branded clothing; Tiled-compatible map editor; White label: logo, colors and custom address | L |
| **C5-22** Own games, physics, recognition, stories and photo mode | Photo mode: capture the space; 24-hour video stories; Built-in multiplayer games with leaderboard; Object physics: football and balls; Peer recognition and rewards | XL |
| **C5-30** AI assistant and agents on the map, and tasks | Turn a time typed in chat into a meeting; Office-aware AI assistant; AI agents with their own place on the map; Built-in tasks | XL |
| **C5-31** Directional audio, touch-up, translation, media board and footsteps | Directional audio: your voice carries further where you face; Transcript translation; Media board with preloaded videos and sounds; Touch up my appearance; Footstep sounds and room effects | L |
| **C5-32** Screen recorder, physical room and Teams and Meet bridge | Screen recorder with a share link; Physical room connected to the map; Microsoft Teams and Google Meet bridge | XL |
| **C5-33** Per-member billing and SCIM | Per-member subscription and billing; SCIM provisioning | L |
