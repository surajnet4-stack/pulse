'use strict';

/**
 * Pulse database.
 * A single SQLite file (data/pulse.db) so tickets, settings and warns survive restarts.
 * All SQL lives here, so the rest of the bot never writes raw queries.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');

const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(path.join(dataDir, 'transcripts'), { recursive: true });

const db = new Database(path.join(dataDir, 'pulse.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  guild_id        TEXT PRIMARY KEY,
  prefix          TEXT,
  ticket_category TEXT,
  ticket_log      TEXT,
  mod_log         TEXT,
  welcome_channel TEXT,
  goodbye_channel TEXT,
  stats_channel   TEXT,
  autorole        TEXT,
  panel_channel   TEXT,
  panel_message   TEXT,
  ticket_count    INTEGER DEFAULT 0,
  created_at      INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS warns (
  id         TEXT PRIMARY KEY,
  guild_id   TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  mod_id     TEXT NOT NULL,
  reason     TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS warns_user ON warns (guild_id, user_id);

CREATE TABLE IF NOT EXISTS tickets (
  id           TEXT PRIMARY KEY,
  guild_id     TEXT NOT NULL,
  channel_id   TEXT NOT NULL,
  message_id   TEXT,
  user_id      TEXT NOT NULL,
  type         TEXT NOT NULL,
  priority     TEXT DEFAULT 'normal',
  status       TEXT DEFAULT 'open',
  claimed_by   TEXT,
  created_at   INTEGER NOT NULL,
  closed_at    INTEGER
);
CREATE INDEX IF NOT EXISTS tickets_channel ON tickets (channel_id);

CREATE TABLE IF NOT EXISTS user_notes (
  id         TEXT PRIMARY KEY,
  guild_id   TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  mod_id     TEXT NOT NULL,
  text       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS user_notes_user ON user_notes (guild_id, user_id);

CREATE TABLE IF NOT EXISTS ticket_notes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id  TEXT NOT NULL,
  author_id  TEXT NOT NULL,
  text       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS polls (
  id         TEXT PRIMARY KEY,
  guild_id   TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT,
  question   TEXT NOT NULL,
  options    TEXT NOT NULL,
  votes      TEXT NOT NULL,
  ends_at    INTEGER NOT NULL,
  closed     INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
`);

/** Small readable id, e.g. "k3f9qa". Used for warns and tickets. */
function shortId(size = 6) {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(size);
  let out = '';
  for (let i = 0; i < size; i++) out += chars[bytes[i] % chars.length];
  return out;
}

const settingsDefaults = () => ({
  guild_id: '',
  prefix: null,
  ticket_category: null,
  ticket_log: null,
  mod_log: null,
  welcome_channel: null,
  goodbye_channel: null,
  stats_channel: null,
  autorole: null,
  panel_channel: null,
  panel_message: null,
  ticket_count: 0,
  created_at: Date.now(),
});

/* ------------------------------------------------------------------ settings */

function getSettings(guildId) {
  if (!guildId) return settingsDefaults();
  let row = db.prepare('SELECT * FROM settings WHERE guild_id = ?').get(guildId);
  if (!row) {
    db.prepare('INSERT INTO settings (guild_id, created_at) VALUES (?, ?)').run(guildId, Date.now());
    row = db.prepare('SELECT * FROM settings WHERE guild_id = ?').get(guildId);
  }
  return { ...settingsDefaults(), ...row };
}

/** Patch any settings column. Only known keys are written. */
function setSettings(guildId, patch) {
  const allowed = [
    'prefix', 'ticket_category', 'ticket_log', 'mod_log', 'welcome_channel',
    'goodbye_channel', 'stats_channel', 'autorole', 'panel_channel', 'panel_message', 'ticket_count',
  ];
  const keys = Object.keys(patch).filter((k) => allowed.includes(k));
  if (!keys.length) return getSettings(guildId);
  getSettings(guildId); // make sure the row exists
  const sql = `UPDATE settings SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE guild_id = ?`;
  db.prepare(sql).run(...keys.map((k) => patch[k]), guildId);
  return getSettings(guildId);
}

/** Returns the prefix. null = use the default, '' = no prefix at all. */
function getPrefix(guildId) {
  const row = getSettings(guildId);
  return row.prefix;
}

/* --------------------------------------------------------------------- warns */

function addWarn(guildId, userId, modId, reason) {
  const id = shortId();
  db.prepare('INSERT INTO warns (id, guild_id, user_id, mod_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, guildId, userId, modId, reason, Date.now());
  return id;
}

function getWarns(guildId, userId) {
  return db.prepare('SELECT * FROM warns WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC')
    .all(guildId, userId);
}

function getWarnById(id) {
  return db.prepare('SELECT * FROM warns WHERE id = ?').get(id);
}

function removeWarn(id) {
  return db.prepare('DELETE FROM warns WHERE id = ?').run(id).changes > 0;
}

function countWarns(guildId, userId) {
  return db.prepare('SELECT COUNT(*) AS n FROM warns WHERE guild_id = ? AND user_id = ?')
    .get(guildId, userId).n;
}

/* --------------------------------------------------------------- user notes */

function addUserNote(guildId, userId, modId, text) {
  const id = shortId();
  db.prepare('INSERT INTO user_notes (id, guild_id, user_id, mod_id, text, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, guildId, userId, modId, text, Date.now());
  return id;
}

function getUserNotes(guildId, userId) {
  return db.prepare('SELECT * FROM user_notes WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC')
    .all(guildId, userId);
}

/* ------------------------------------------------------------------- tickets */

function createTicket(guildId, channelId, userId, type) {
  const id = shortId(8);
  db.prepare(`INSERT INTO tickets (id, guild_id, channel_id, user_id, type, priority, status, created_at)
              VALUES (?, ?, ?, ?, ?, 'normal', 'open', ?)`)
    .run(id, guildId, channelId, userId, type, Date.now());
  const row = getSettings(guildId);
  setSettings(guildId, { ticket_count: (row.ticket_count || 0) + 1 });
  return id;
}

function getTicketByChannel(channelId) {
  return db.prepare('SELECT * FROM tickets WHERE channel_id = ?').get(channelId);
}

function getTicket(id) {
  return db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
}

function updateTicket(id, patch) {
  const allowed = ['priority', 'status', 'claimed_by', 'closed_at', 'channel_id', 'message_id'];
  const keys = Object.keys(patch).filter((k) => allowed.includes(k));
  if (!keys.length) return getTicket(id);
  db.prepare(`UPDATE tickets SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .run(...keys.map((k) => patch[k]), id);
  return getTicket(id);
}

function addTicketNote(ticketId, authorId, text) {
  db.prepare('INSERT INTO ticket_notes (ticket_id, author_id, text, created_at) VALUES (?, ?, ?, ?)')
    .run(ticketId, authorId, text, Date.now());
}

function getTicketNotes(ticketId) {
  return db.prepare('SELECT * FROM ticket_notes WHERE ticket_id = ? ORDER BY id ASC').all(ticketId);
}

/* --------------------------------------------------------------------- polls */

function createPoll(guildId, channelId, question, options, endsAt) {
  const id = shortId(6);
  db.prepare(`INSERT INTO polls (id, guild_id, channel_id, question, options, votes, ends_at, created_at)
              VALUES (?, ?, ?, ?, ?, '{}', ?, ?)`)
    .run(id, guildId, channelId, question, JSON.stringify(options), endsAt, Date.now());
  return getPoll(id);
}

function getPoll(id) {
  return db.prepare('SELECT * FROM polls WHERE id = ?').get(id);
}

function setPollMessage(id, messageId) {
  db.prepare('UPDATE polls SET message_id = ? WHERE id = ?').run(messageId, id);
}

function setPollVotes(id, votes) {
  db.prepare('UPDATE polls SET votes = ? WHERE id = ?').run(JSON.stringify(votes), id);
}

function closePoll(id) {
  db.prepare('UPDATE polls SET closed = 1 WHERE id = ?').run(id);
}

function getOpenPolls() {
  return db.prepare('SELECT * FROM polls WHERE closed = 0').all();
}

module.exports = {
  db,
  dataDir,
  transcriptsDir: path.join(dataDir, 'transcripts'),
  shortId,
  getSettings,
  setSettings,
  getPrefix,
  addWarn,
  getWarns,
  getWarnById,
  removeWarn,
  countWarns,
  addUserNote,
  getUserNotes,
  createTicket,
  getTicket,
  getTicketByChannel,
  updateTicket,
  addTicketNote,
  getTicketNotes,
  createPoll,
  getPoll,
  setPollMessage,
  setPollVotes,
  closePoll,
  getOpenPolls,
};
