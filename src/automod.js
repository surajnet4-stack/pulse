'use strict';

/**
 * Simple automod: invites, mass mentions and spam.
 * It deletes the message, warns the member in the channel and writes to #mod-logs.
 */

const config = require('./config');
const ui = require('./ui');
const { modLog, isStaff, cut } = require('./utils');

const INVITE = /(?:discord\.(?:gg|com\/invite|me)\/|discordapp\.com\/invite\/)[a-z0-9-]+/i;
const spamTracker = new Map(); // `${guildId}:${userId}` -> [timestamps]

const SPAM_WINDOW_MS = 6000;
const SPAM_LIMIT = 6;

/** Returns { rule, detail } or null. */
async function inspect(message) {
  if (!message.guild || message.author.bot || !message.member) return null;
  if (isStaff(message.member)) return null;

  if (INVITE.test(message.content || '')) {
    return { rule: 'invite', detail: 'Discord invite link' };
  }

  const mentions = message.mentions.users.size + message.mentions.roles.size;
  if (mentions >= 6) {
    return { rule: 'mentions', detail: `${mentions} mentions in one message` };
  }

  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  const history = (spamTracker.get(key) || []).filter((time) => now - time < SPAM_WINDOW_MS);
  history.push(now);
  spamTracker.set(key, history);
  if (history.length >= SPAM_LIMIT) {
    spamTracker.delete(key);
    return { rule: 'spam', detail: `${SPAM_LIMIT} messages in ${SPAM_WINDOW_MS / 1000}s` };
  }
  return null;
}

/** Run automod on a message. Returns true when the message was removed. */
async function run(message) {
  const hit = await inspect(message);
  if (!hit) return false;

  try {
    await message.delete().catch(() => null);
  } catch {
    /* ignore */
  }

  const notes = {
    invite: 'Please do not post invite links here.',
    mentions: 'Please do not mass-mention people.',
    spam: 'Please slow down and do not spam.',
  };

  const warning = await message.channel
    .send({ embeds: [ui.warn(`${message.author}, ${notes[hit.rule]}`, '🤖 Automod')] })
    .catch(() => null);
  if (warning) setTimeout(() => warning.delete().catch(() => null), 8000);

  // Spam also gives a short timeout, so the channel stays readable.
  if (hit.rule === 'spam' && message.member.moderatable) {
    await message.member.timeout(5 * 60000, 'Automod: spam').catch(() => null);
  }

  await modLog(message.guild, ui.embed({
    title: '🤖 Automod',
    fields: [
      { name: '👤 Member', value: `${message.author} \`${message.author.id}\``, inline: true },
      { name: '📁 Channel', value: `${message.channel}`, inline: true },
      { name: '🚩 Rule', value: `${hit.rule} — ${hit.detail}`, inline: false },
      { name: '💬 Message', value: cut(message.content || '_no text_', 512), inline: false },
    ],
    color: config.theme.danger,
    timestamp: true,
  }));

  return true;
}

module.exports = { run, inspect };
