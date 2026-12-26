'use strict';

/**
 * Small helpers used by many commands:
 * permissions and role hierarchy, duration parsing, logging and DMs.
 */

const config = require('./config');
const db = require('./db');
const ui = require('./ui');

/** Error a command can throw to stop with a friendly message. */
class UsageError extends Error {}

const STAFF_ROLE_NAMES = ['owner', 'admin', 'moderator', 'team', 'staff', 'mod'];
const ADMIN_ROLE_NAMES = ['owner', 'admin'];

function hasRoleNamed(member, names) {
  if (!member || !member.roles || !member.roles.cache) return false;
  return member.roles.cache.some((role) => names.includes(role.name.toLowerCase()));
}

function isOwner(member) {
  if (!member) return false;
  return member.id === member.guild.ownerId || (config.ownerId && member.id === config.ownerId);
}

function isAdmin(member) {
  if (!member) return false;
  if (isOwner(member)) return true;
  return member.permissions.has('ManageGuild') || hasRoleNamed(member, ADMIN_ROLE_NAMES);
}

function isStaff(member) {
  if (!member) return false;
  if (isAdmin(member)) return true;
  return (
    member.permissions.has('ModerateMembers') ||
    member.permissions.has('ManageMessages') ||
    hasRoleNamed(member, STAFF_ROLE_NAMES)
  );
}

/** Can this member use a command with the given permission level? */
function hasPermission(member, level) {
  if (!level) return true;
  if (level === 'owner') return isOwner(member);
  if (level === 'admin') return isAdmin(member);
  if (level === 'staff') return isStaff(member);
  return true;
}

/**
 * Role hierarchy check used by every moderation command.
 * Returns a friendly reason, or null when the action is safe.
 * We never act on a member whose top role is above or equal to the bot's.
 */
function checkTarget(guild, actor, target) {
  if (!target) return 'I cannot find that member.';
  const me = guild.members.me;
  if (!me) return 'I am not ready yet. Try again in a moment.';
  if (target.id === me.id) return 'I cannot do that to myself.';
  if (target.id === guild.ownerId) return 'I cannot do that to the server owner.';
  if (me.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    return `**${target.user.tag}** has a role that is higher than or equal to mine. Move my role up first.`;
  }
  if (actor && actor.id !== guild.ownerId && actor.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    return `**${target.user.tag}** has a role that is higher than or equal to yours.`;
  }
  return null;
}

/** The bot needs the permission, and the member must be manageable. */
function checkBotPermission(channel, permission) {
  const me = channel.guild.members.me;
  if (!me) return 'I am not ready yet.';
  if (!channel.permissionsFor(me)?.has(permission)) {
    return `I need the **${permission}** permission in ${channel}.`;
  }
  return null;
}

/** Parse "10m", "2h", "1d", "30s" into milliseconds. */
function parseDuration(input) {
  if (!input) return null;
  const match = String(input).trim().match(/^(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|week|weeks)$/i);
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2].toLowerCase()[0];
  const table = { s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000 };
  return value * table[unit];
}

/** 5400000 -> "1h 30m". */
function formatDuration(ms) {
  if (!ms || ms < 1000) return '0s';
  const parts = [];
  const units = [
    ['d', 86400000],
    ['h', 3600000],
    ['m', 60000],
    ['s', 1000],
  ];
  let left = ms;
  for (const [label, size] of units) {
    const n = Math.floor(left / size);
    if (n > 0) {
      parts.push(`${n}${label}`);
      left -= n * size;
    }
  }
  return parts.slice(0, 2).join(' ');
}

/** Post an embed to the guild's #mod-logs channel. Never throws. */
async function modLog(guild, embed) {
  try {
    const settings = db.getSettings(guild.id);
    if (!settings.mod_log) return;
    const channel = guild.channels.cache.get(settings.mod_log) || (await guild.channels.fetch(settings.mod_log).catch(() => null));
    if (!channel) return;
    await channel.send({ embeds: [embed] });
  } catch (err) {
    console.error('[Pulse] Could not send the mod-log entry:', err.message);
  }
}

/** Send a moderation log entry with a standard layout. */
async function logAction(guild, { action, emoji = '🛡️', moderator, target, reason, extra, color }) {
  const fields = [
    { name: '👤 Member', value: target ? `${target} \`${target.id}\`` : 'Unknown', inline: true },
    { name: '🛡️ Moderator', value: moderator ? `${moderator} \`${moderator.id}\`` : 'Unknown', inline: true },
  ];
  if (reason) fields.push({ name: '📝 Reason', value: String(reason).slice(0, 1024) });
  if (extra) fields.push(...extra);
  await modLog(guild, ui.embed({ title: `${emoji} ${action}`, fields, color: color || config.theme.info, timestamp: true }));
}

/** Direct message a member. Returns true when the DM was delivered. */
async function dmMember(user, embed) {
  try {
    const dm = await user.createDM();
    await dm.send({ embeds: [embed] });
    return true;
  } catch {
    return false;
  }
}

/** Find a member from a mention, an ID or a name. */
async function resolveMember(guild, raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  const mention = text.match(/^<@!?(\d{15,25})>$/);
  if (mention) {
    return guild.members.cache.get(mention[1]) || (await guild.members.fetch(mention[1]).catch(() => null));
  }
  // Accept an id with or without a leading @.
  const asId = text.replace(/^@/, '');
  if (/^\d{15,25}$/.test(asId)) {
    return guild.members.cache.get(asId) || (await guild.members.fetch(asId).catch(() => null));
  }
  const clean = text.replace(/^@/, '').toLowerCase();
  const cached = guild.members.cache.find(
    (m) => m.user.username.toLowerCase() === clean || (m.nickname || '').toLowerCase() === clean,
  );
  if (cached) return cached;
  const searched = await guild.members.search({ query: clean, limit: 1 }).catch(() => null);
  return searched?.first() || null;
}

/** Find a role by name or mention. */
function resolveRole(guild, raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  const mention = text.match(/^<@&(\d{15,25})>$/);
  if (mention) return guild.roles.cache.get(mention[1]) || null;
  if (/^\d{15,25}$/.test(text)) return guild.roles.cache.get(text) || null;
  const clean = text.replace(/^@/, '').toLowerCase();
  return guild.roles.cache.find((r) => r.name.toLowerCase() === clean) || null;
}

/** Find a channel by mention, ID or name. */
function resolveChannel(guild, raw) {
  if (!raw) return null;
  const mention = String(raw).trim().match(/^<#(\d{15,25})>$/);
  if (mention) return guild.channels.cache.get(mention[1]) || null;
  if (/^\d{15,25}$/.test(String(raw).trim())) return guild.channels.cache.get(String(raw).trim()) || null;
  const clean = String(raw).replace(/^#/, '').toLowerCase();
  return guild.channels.cache.find((c) => c.name.toLowerCase() === clean) || null;
}

/** Split a command line into words, keeping "quoted words" together. */
function tokenize(input) {
  const tokens = [];
  const re = /"([^"]+)"|(\S+)/g;
  let match;
  while ((match = re.exec(input)) !== null) tokens.push(match[1] ?? match[2]);
  return tokens;
}

/** Short, safe text for an embed field. */
function cut(text, max = 1024) {
  const value = String(text ?? '').trim();
  if (!value) return '—';
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Log an error without stopping the bot. */
function logError(where, err) {
  console.error(`[Pulse] ${where}:`, err?.stack || err?.message || err);
}

module.exports = {
  UsageError,
  hasPermission,
  isOwner,
  isAdmin,
  isStaff,
  hasRoleNamed,
  checkTarget,
  checkBotPermission,
  parseDuration,
  formatDuration,
  modLog,
  logAction,
  dmMember,
  resolveMember,
  resolveRole,
  resolveChannel,
  tokenize,
  cut,
  logError,
};
