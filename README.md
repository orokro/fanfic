# Fanfic Collab

A fan fiction party game for streamers. Writers take turns adding one line to a story, and each writer only sees the line before theirs. Viewers watch the whole story unfold on an OBS widget. At the end, everyone reads the finished story together.

- **Website + API**: Express + Socket.IO + SQLite (`node:sqlite`, built in), one Node process.
- **Web mode**: round-robin writing on the website. No Chat-Toys needed.
- **Chat Toys mode**: every streamer writes a candidate line (or two at a time, head-to-head) and chat votes with `!sentence B`. Needs the plugin linked.
- **OBS widget**: `/w/CODE?k=KEY`, with four themes.
- **Chat-Toys plugin**: built from `plugin/` into `dist/downloads/fanfic-chattoys.zip`. It's unofficial and friends-only; it's not in the Chat-Toys shop.

Live at **https://fanfic.reallyserious.business**.

---

## Deploy (Apache + pm2)

You need **Node 22.13 or newer** (the database is Node's built-in `node:sqlite`, so nothing gets compiled; check with `node -v`), pm2, and Apache with `mod_proxy`.

### First install

```bash
git clone <repo> fanfic && cd fanfic
cp .env.example .env            # defaults are fine; check PORT and PUBLIC_URL
npm ci && npm run build         # builds the website, the widget and the plugin zip
pm2 start ecosystem.config.cjs
pm2 save                        # if pm2 doesn't start on boot yet: pm2 startup (run the command it prints)
```

### Apache

Copy `deploy/apache-fanfic.conf` to `/etc/apache2/sites-available/fanfic.reallyserious.business.conf`, then:

```bash
sudo a2enmod proxy proxy_http proxy_wstunnel rewrite headers
sudo a2ensite fanfic.reallyserious.business
sudo systemctl reload apache2
sudo certbot --apache -d fanfic.reallyserious.business
```

The rewrite rule forwards WebSocket upgrades. Without it, everything still works over HTTP long-polling, just a bit slower. Check it with `curl https://fanfic.reallyserious.business/api/health`.

### Updating

```bash
git pull && npm run deploy      # npm ci + build + pm2 reload
```

Live rooms survive the reload. Every change is written to SQLite as it happens, and timers are stored as absolute times. Players reconnect automatically and land back where they were, even mid-turn.

### Backups

```bash
npm run backup                  # -> backups/fanfic-YYYY-MM-DD.db, keeps the newest 14
```

Nightly cron example (`crontab -e`):

```
15 4 * * * cd /path/to/fanfic && /usr/bin/npm run backup >> backups/backup.log 2>&1
```

### Housekeeping

The server sweeps hourly. Rooms untouched for `ROOM_IDLE_DAYS` (14) are deleted. Share links for finished stories last `STORY_KEEP_DAYS` (90).

---

## Develop

```bash
npm install
npm run dev          # Node server on :3070 (restarts on change) + Vite on :5173
                     # open http://localhost:5173
npm test             # scheduler, voting, room engine, and end-to-end socket tests
```

Dev tools:

- `npm run build:plugin` builds just the plugin zip into `dist/downloads/`. In dev, the landing page's download link serves it from there (and says so if it isn't built yet).
- `node scripts/fake-plugin.js CODE PASSWORD [channel] [playerName] [url]` pretends to be a Chat-Toys plugin. It links a chat to a room, posts two chat prompts, and casts random votes in every vote, so you can play Chat Toys mode without Chat-Toys.
- `node scripts/plugin-harness.js` runs the **built** plugin (`plugin-dist/`) in a normal browser with a stand-in Chat-Toys SDK. It has buttons for `!sentence`, `!prompt` and plain chat, and shows a log of what the plugin posts to chat. Open `http://localhost:3072/?code=ABCDE&pw=PASSWORD&server=http://localhost:3070`.

---

## How it's put together

```
server/
  index.js            entry point (pm2 / npm start): starts the server
  app.js              Express + Socket.IO + static files; startServer() (tests use it directly)
  config.js           .env settings
  db.js               SQLite: room snapshots + finished stories (migrations via user_version)
  sockets.js          SocketHub: roles, per-socket views, coalesced broadcasts
  rooms/
    Room.js           one room's state machine (lobby -> story -> reveal), both modes
    RoomManager.js    create / load / save-through / sweep
    schedule.js       turn order, shuffle (never twice in a row), Chat Toys pairs
    voting.js         tallies, equal-per-channel weighting, ties
    views.js          what each role may see (the secrecy rule lives here)
shared/
  protocol.js         event names, roles, vote-letter normalizer (used everywhere)
  settings.js         room settings schema + sanitizer (client and server)
web/                  Vue 3 + Vite website and widget page
  src/widget/WidgetStage.vue   the widget renderer, also used by the plugin
plugin/               Chat-Toys plugin sources (manifest, headless, widgets)
scripts/              build-plugin, dev, backup, fake-plugin, plugin-harness
deploy/               Apache VirtualHost
tests/                node --test suites
```

### The secret

During a Web-mode story, the server only ever sends a player the text handed to them: the prompt on turn 1, otherwise the previous line, and only while it's their turn. Earlier lines never reach a player's browser until the reveal, so dev tools can't spoil it (see `views.js` and the "secret kept" test in `tests/sockets.test.js`). The OBS widget sees everything, so the widget URL has its own key that only the host can see.

### Roles and access

| Who | Joins with | Sees |
| --- | --- | --- |
| Player | room code + password, then a saved token (refresh-safe) | lobby, their own hand-off, names and turn order |
| Widget | room code + view key (`/w/CODE?k=...`) | the whole story, live typing, votes, scores |
| Plugin | room code + password | the widget view + its own link status; can vote and add chat prompts |

### Storage

Each room is one JSON snapshot in `rooms` (players, prompts, settings, the story in progress), written about 300 ms after every change. Finished stories go to `stories` for the `/s/:slug` share pages. Votes in progress are only kept in memory, so a restart during a vote clears that vote.

---

## The Chat-Toys plugin

`npm run build` writes `dist/downloads/fanfic-<version>.zip` and `dist/downloads/fanfic-chattoys.zip` (the stable link on the landing page). Streamers install it with **Import zip** in Chat-Toys, or by dropping it in their plugins folder.

- **Headless script**: holds the socket, handles `!sentence` / `!prompt`, bare-letter votes (`b`, `B!`, `(b)`: any casing, only while a vote is open, only for letters in play), mirrors the room into `CT.state`, and posts game updates in chat.
- **Story + Voting widget**: the same renderer as the website widget, with the real command words and a ★ on the linked streamer's lines.
- **Prompt Board widget**: chat's `!prompt` ideas as sticky notes.
- **Settings**: room code, password, channel name, your name in the room, prompt/announcement toggles, and widget look.

**Network permission.** The manifest declares `"apiVersion": 3`, so it installs on Chat-Toys 0.6.0 and newer. It also already lists `net:connect` and `"network": ["fanfic.reallyserious.business"]`. Today, Chat-Toys doesn't gate plugin network access (CSP is off and the iframe sandbox doesn't block sockets), so it simply works. When Chat-Toys adds `net:connect` enforcement (see the design plan), consent already granted for it carries over. Bump the plugin to `apiVersion: 4` then.

To release a new plugin version, bump `version` in `plugin/manifest.json` and redeploy.
