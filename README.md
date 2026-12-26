# Pulse

**The all-in-one Discord bot for 4VILL LABS. Made by Frz.**

Pulse runs moderation, tickets, roles, FAQ, AI answers, polls, music and automod from one small Node.js process.
It keeps its data in a single SQLite file, so tickets, settings and warns survive a restart.

---

## What it does

| Area | Commands |
| --- | --- |
| Setup | `/setup`, `/prefix` |
| Info | `/about`, `/projects`, `/status`, `/faq`, `/ask`, `/help`, `/ping` |
| Moderation | `/ban`, `/kick`, `/timeout`, `/warn`, `/warns`, `/unwarn`, `/clear`, `/slowmode`, `/lock`, `/unlock`, `/unban`, `/softban`, `/note` |
| Roles | `/admin`, `/mod`, `/guest`, `/role add`, `/role remove` |
| Tickets | `/ticket panel`, `/ticket close` |
| Polls | `/poll` |
| Music | `/play`, `/skip`, `/stop`, `/queue` |

Every command also works as a text command, using the server prefix. The owner can set any prefix, or **no prefix at all**.

```
;ban @user spamming        (prefix ";")
!ban @user spamming        (prefix "!")
ban @user spamming         (no prefix)
/ban user:@user reason:spamming   (always works)
```

**Good to know**

* Moderation always checks role hierarchy. Pulse never acts on a member whose top role is above or equal to its own.
* Every action goes to **#mod-logs**, and the member gets a short DM.
* Warns are stored with an id. Three warns give an automatic 1 hour timeout.
* Tickets have a select menu, a short form, a private channel, claim / note / priority / close, and an HTML transcript.
* The ticket log message carries the transcript file. If you set `PUBLIC_URL`, it also gets a clickable link.
* Automod blocks invite links, mass mentions and spam, and writes to #mod-logs.
* Every reply is an embed. Every error becomes a friendly embed. The process does not crash.
* The bot reads `status.json` from this public repo, so `/projects` and `/status` need no private API.

---

## How to run

Needs **Node.js 22 or newer**.

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
# open .env and fill in DISCORD_TOKEN and OWNER_ID
node index.js             # or: npm start
```

Check everything without Discord:

```bash
npm run check
```

Make the images again (only if you want to change them):

```bash
npm run assets
```

### Environment variables

| Name | Needed | What it is |
| --- | --- | --- |
| `DISCORD_TOKEN` | yes | Bot token from the Discord Developer Portal |
| `OWNER_ID` | yes | Frz's Discord user ID. Unlocks owner commands such as `/prefix` |
| `AI_BASE_URL` | no | OpenAI-compatible endpoint. Default: `https://integrate.api.nvidia.com/v1` |
| `AI_API_KEY` | no | Key for that endpoint. Without it, `/ask` says the AI is not set up |
| `AI_MODEL` | no | Default: `nvidia/nemotron-3.5-lightning:free` |
| `LAVALINK_URL` | no | Lavalink v4 URL, for example `https://lavalink.example.com` |
| `LAVALINK_KEY` | no | Lavalink password. Without both music values, music says "not set up yet" |
| `PORT` | no | Web server port. Default `3000`. Serves `/health` and ticket transcripts |
| `PUBLIC_URL` | no | Public base URL for transcript links, for example `https://pulse.example.com` |

Never commit the real `.env`. Only `.env.example` is in the repo.

---

## First run on the server

1. Invite the bot (see the link below).
2. Run `/setup` in **4VILL LABS**. Pulse creates:
   * roles **Owner**, **Admin**, **Moderator**, **Team**, **Member**
   * categories **tickets**, **staff**, **community**
   * channels **#mod-logs**, **#ticket-logs**, **#welcome**, **#goodbye**
   * a **📊** stats voice channel that Pulse renames with live numbers
3. Move the Pulse role **above** the roles it must manage (Server Settings → Roles).
4. Run `/ticket panel` in a public channel.
5. Set your prefix with `/prefix ;` — or `/prefix none` for no prefix.

---

## Invite link

Replace `YOUR_CLIENT_ID` with the Application ID from the Developer Portal:

```
https://discord.com/api/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=1099783597270&scope=bot%20applications.commands
```

Scopes: **bot** and **applications.commands**.

Permissions in that link:

> View Channels, Manage Channels, Manage Roles, Kick Members, Ban Members, Moderate Members,
> Manage Messages, Send Messages, Embed Links, Attach Files, Read Message History,
> Add Reactions, Use External Emojis, View Audit Log, Connect, Speak

You can also use the **Administrator** permission while testing. The full list above is safer for a live server.

---

## Host on Kravn (panel.kravn.org)

1. Log in at **https://panel.kravn.org**.
2. **Create a server** → choose the **Node.js** egg / runtime, version **22** (or newer).
3. Give it a name, for example `pulse`.
4. Upload the repo: **Files** → upload the project zip and unzip it, or use **Git** if the panel has a Git tab with `https://github.com/surajnet4-stack/pulse`.
5. Open the **Startup** / **Variables** tab and add:

   ```
   DISCORD_TOKEN   = (your token)
   OWNER_ID        = (your Discord user ID)
   AI_BASE_URL     = https://integrate.api.nvidia.com/v1
   AI_API_KEY      = (optional)
   AI_MODEL        = nvidia/nemotron-3.5-lightning:free
   LAVALINK_URL    = (optional)
   LAVALINK_KEY    = (optional)
   PORT            = 3000
   PUBLIC_URL      = (optional, only if you want transcript links)
   ```

6. Set the start command to `npm install && node index.js` (or run `npm install` once in the console, then `node index.js`).
7. Start the server and watch the console. You should see `Logged in as Pulse#…`.
8. Keep the server **always on** if the panel has that option.

The bot needs no inbound port for Discord. `PORT` is only for the health page and transcript links.

If the panel asks for a file instead of env vars, **do not** put the token in a file in the repo. Use the panel's own environment/secret field.

### Backup host: Sillydev (sillydev.co.uk)

1. Log in to the **Sillydev** panel → **Create Server** → **Node.js** → version 22.
2. Upload the project files (zip and unzip, or Git clone `https://github.com/surajnet4-stack/pulse`).
3. **Startup** tab: set `node index.js` (run `npm install` in the console the first time).
4. **Environment** / **Variables**: add the same values as above.
5. Start the server. Check the console for `Logged in as Pulse#…`.
6. Open `/setup` + `/ticket panel` in the server again only if you changed servers — settings are saved in `data/pulse.db`, so keep that file when you move hosts.

---

## The 3 steps only Frz can do

1. **Make the bot** in the **Discord Developer Portal** (https://discord.com/developers/applications):
   * **New Application** → name it `Pulse`.
   * **Bot** tab → **Reset Token** → copy the token.
   * On the **Bot** tab, turn **on**: `Presence Intent` is not needed, but the bot needs **Server Members Intent** and **Message Content Intent**.
   * **Installation** tab → Guild Install → scopes `bot` + `applications.commands` → permissions as above.
2. **Put the token in the host**: paste it into `DISCORD_TOKEN` in the Kravn (or Sillydev) environment variables. Never send it in chat or put it in a file.
3. **Invite the bot to 4VILL LABS**: open the invite link from above (or the one in the Developer Portal → Installation) and pick the server **4VILL LABS** (ID `1586299919767961665`). Allow the permissions, then run `/setup` in the server.

---

## Editing the public data

Two files shape what the bot shows. Both are safe to edit and push.

### `status.json`

* `projects[]` — `name`, `status` (`finished`, `ongoing`, `pending`), `description`, `url`
* `sites[]` — `name`, `url` — these are pinged by `/status` for up/down and latency
* `updated` — a date string shown under `/projects`

Pulse refreshes this file from `https://raw.githubusercontent.com/surajnet4-stack/pulse/main/status.json` every 10 minutes, and falls back to the local copy when the network fails. Push your change to `main` and it appears in Discord.

### `faq.json`

* `about`, `sells[]`, `prices{}`, `contact{}`, `projects`
* `questions[]` — each has `question` and `answer`. These become the buttons in `/faq`.

`/ask` sends the whole file to the AI as its only source of truth. If the answer is not in the file, the bot replies exactly: **"I don't know, email Frz"**. Prices are never invented.

---

## Project layout

```
index.js                 entry file: bot, web server, timers
src/config.js            env + theme
src/db.js                SQLite: settings, warns, notes, tickets, polls
src/ui.js                embeds, colours, footer
src/utils.js             permissions, hierarchy, parsing, logs, DMs
src/handlers.js          slash + text + button + modal router
src/commands/            every command, one registry for both styles
src/tickets.js           ticket panel, form, channel, buttons, transcript
src/ticket-types.js      the 5 ticket types and their questions
src/transcript.js        HTML transcript writer
src/polls.js             poll embeds, votes, timed close
src/music.js             small Lavalink v4 client
src/automod.js           invite, mass mention and spam filter
src/events.js            welcome, goodbye, autorole, stats channel
src/status.js            status.json + uptime checks
src/ai.js                /ask, FAQ-only answers
assets/                  logo.png, banner.png
scripts/                 make-assets.js, check.js
status.json, faq.json    the public data the bot shows
```

## Data and backups

* `data/pulse.db` — settings, warns, tickets, polls. **Back this up.**
* `data/transcripts/` — closed ticket transcripts (HTML).

Both are ignored by git, because they can hold private server data.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `Pulse cannot start: DISCORD_TOKEN is empty` | Add the token to the host environment variables |
| `Pulse could not log in` | Token is wrong or was reset. Copy a new one |
| Slash commands do not show | Wait up to 1 hour (global commands), or remove and re-invite the bot |
| "I need permission …" | Give the Pulse role that permission in that channel |
| "has a role that is higher than or equal to mine" | Move the Pulse role above that role in Server Settings → Roles |
| Music says "not set up" | Set `LAVALINK_URL` and `LAVALINK_KEY`, then restart |
| Ticket panel says run `/setup` | Run `/setup` once in the server |

---

Made by **Frz** · 4VILL LABS · suraj.net4@gmail.com
