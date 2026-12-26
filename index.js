'use strict';

/**
 * Pulse - the Discord bot of 4VILL LABS.
 * Made by Frz.
 *
 * One process, one entry file:
 *   node index.js
 *
 * It starts the bot, the ticket web server (PORT) and a few timers.
 * Every failure is logged; the process is not allowed to crash.
 */

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const {
  Client,
  GatewayIntentBits,
  Partials,
  Events,
  ActivityType,
} = require('discord.js');
const config = require('./src/config');
const db = require('./src/db');
const ui = require('./src/ui');
const registry = require('./src/commands');
const handlers = require('./src/handlers');
const events = require('./src/events');
const { getMusic } = require('./src/music');
const { checkEndedPolls } = require('./src/polls');
const { getStatus } = require('./src/status');
const { logError } = require('./src/utils');

/* ----------------------------------------------------------- small web server */

function startServer() {
  const app = express();

  app.get('/health', (req, res) => {
    res.json({
      name: 'Pulse',
      ok: true,
      uptime: Math.floor(process.uptime()),
      guilds: global.pulseClient?.guilds.cache.size || 0,
      ping: Math.round(global.pulseClient?.ws.ping || 0),
    });
  });

  // Ticket transcripts are only served from the transcripts folder.
  app.get('/transcript/:file', (req, res) => {
    const file = path.basename(req.params.file);
    if (!/^[\w.-]+\.html$/.test(file)) return res.status(400).send('Bad file name.');
    const full = path.join(db.transcriptsDir, file);
    if (!fs.existsSync(full)) return res.status(404).send('Transcript not found.');
    return res.sendFile(full);
  });

  app.get('/', (req, res) => {
    res.type('text/plain').send('Pulse is running. Made by Frz · 4VILL LABS');
  });

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`[Pulse] Web server on http://0.0.0.0:${config.port}`);
  });
  server.on('error', (err) => console.error('[Pulse] Web server error:', err.message));
  return server;
}

/* ---------------------------------------------------------------------- bot */

function buildClient() {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildModeration,
    ],
    partials: [Partials.Channel, Partials.GuildMember, Partials.Message, Partials.User],
    allowedMentions: { parse: ['users'], repliedUser: false },
  });
}

/** Register the slash commands globally. */
async function registerSlashCommands(client) {
  const data = registry.slashData();
  await client.application.commands.set(data);
  console.log(`[Pulse] ${data.length} slash commands are registered globally.`);
}

function startTimers(client) {
  // Close polls that reached their end time.
  setInterval(() => {
    checkEndedPolls(client).catch((err) => logError('poll timer', err));
  }, 15000).unref();

  // Stats channel, every 10 minutes.
  setTimeout(() => events.updateStats(client).catch(() => null), 15000);
  setInterval(() => {
    events.updateStats(client).catch(() => null);
  }, 10 * 60 * 1000).unref();

  // Keep status.json warm.
  setInterval(() => {
    getStatus().catch(() => null);
  }, 10 * 60 * 1000).unref();
}

async function main() {
  if (!config.token) {
    console.error([
      '',
      '  Pulse cannot start: DISCORD_TOKEN is empty.',
      '',
      '  1. Copy .env.example to .env  (or set the variables in your host panel).',
      '  2. Put the bot token from the Discord Developer Portal in DISCORD_TOKEN.',
      '  3. Run: node index.js',
      '',
      '  The README has the full steps.',
      '',
    ].join('\n'));
    process.exit(1);
  }

  if (!fs.existsSync(path.join(__dirname, 'assets', 'logo.png'))) {
    console.warn('[Pulse] assets/logo.png is missing. Run "npm run assets" to make it.');
  }

  startServer();

  const client = buildClient();
  global.pulseClient = client;

  client.on(Events.Error, (err) => logError('client error', err));
  client.on(Events.Warn, (info) => console.warn('[Pulse] Discord warning:', info));

  handlers.register(client);

  const music = getMusic(client);

  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`[Pulse] Logged in as ${readyClient.user.tag}`);
    readyClient.user.setActivity('4VILL LABS · /help', { type: ActivityType.Watching });

    try {
      await registerSlashCommands(readyClient);
    } catch (err) {
      console.error('[Pulse] Could not register the slash commands:', err.message);
    }

    startTimers(readyClient);
  });

  try {
    await client.login(config.token);
  } catch (err) {
    console.error([
      '',
      '  Pulse could not log in to Discord.',
      `  Reason: ${err.message}`,
      '',
      '  Check DISCORD_TOKEN. Get a new token in the Discord Developer Portal:',
      '  Your app -> Bot -> Reset Token. Then paste it in the host environment variables.',
      '',
    ].join('\n'));
    process.exit(1);
  }

  async function shutdown(signal) {
    console.log(`[Pulse] ${signal} received. Closing cleanly.`);
    music.shutdown();
    try {
      await client.destroy();
    } catch {
      /* ignore */
    }
    try {
      db.db.close();
    } catch {
      /* ignore */
    }
    process.exit(0);
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

/** Last line of defence: log and keep running. */
process.on('unhandledRejection', (reason) => {
  console.error('[Pulse] Unhandled promise rejection:', reason?.stack || reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Pulse] Unexpected error:', err?.stack || err);
});

if (require.main === module) {
  main().catch((err) => {
    console.error('[Pulse] Fatal start error:', err?.stack || err);
    process.exit(1);
  });
}

module.exports = { main, buildClient, startServer, registerSlashCommands, startTimers, ui };
