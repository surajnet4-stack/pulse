'use strict';

/**
 * Moderation commands.
 * Every command checks the role hierarchy first, logs to #mod-logs,
 * and sends the member a short DM.
 */

const { PermissionsBitField } = require('discord.js');
const config = require('../config');
const db = require('../db');
const ui = require('../ui');
const {
  checkTarget,
  parseDuration,
  formatDuration,
  logAction,
  dmMember,
  cut,
  UsageError,
} = require('../utils');

const T = config.theme;

function botCan(ctx, flag) {
  return ctx.guild.members.me?.permissions.has(flag);
}

async function dm(user, title, lines) {
  return dmMember(user, ui.embed({ title, description: lines.join('\n'), color: T.warning }));
}

/** Shared guard for a moderation action. Throws a friendly UsageError. */
function moderationGuard(ctx, flag, { allowBot = false } = {}) {
  if (!ctx.guild) throw new UsageError('This command only works inside a server.');
  const target = ctx.params.user;
  if (!target) throw new UsageError('I cannot find that member. Mention them or give their ID.');
  if (target.user?.bot && !allowBot) throw new UsageError('That is a bot. Use a normal member.');
  const problem = checkTarget(ctx.guild, ctx.member, target);
  if (problem) throw new UsageError(problem);
  if (!botCan(ctx, flag)) throw new UsageError(`I need the **${flag}** permission to do that.`);
  return target;
}

const ban = {
  name: 'ban',
  description: 'Ban a member.',
  usage: 'ban @user [reason]',
  category: 'Moderation',
  permission: 'staff',
  args: [
    { name: 'user', type: 'user', description: 'Member to ban', required: true },
    { name: 'reason', type: 'string', description: 'Why', required: false, rest: true },
  ],
  async run(ctx) {
    const target = moderationGuard(ctx, PermissionsBitField.Flags.BanMembers);
    const reason = ctx.params.reason || 'No reason given';
    await target.ban({ reason: `${reason} · by ${ctx.user.tag}` });
    await dm(target.user, '🔨 You were banned', [`**Server:** ${ctx.guild.name}`, `**Reason:** ${cut(reason, 500)}`]);
    await logAction(ctx.guild, {
      action: 'Member banned', emoji: '🔨', moderator: ctx.user, target: target.user, reason, color: T.danger,
    });
    return ctx.reply({ embeds: [ui.embed({ title: '🔨 Banned', description: `**${target.user.tag}** is banned.\n**Reason:** ${cut(reason, 500)}`, color: T.danger, timestamp: true })] });
  },
};

const kick = {
  name: 'kick',
  description: 'Kick a member.',
  usage: 'kick @user [reason]',
  category: 'Moderation',
  permission: 'staff',
  args: [
    { name: 'user', type: 'user', description: 'Member to kick', required: true },
    { name: 'reason', type: 'string', description: 'Why', required: false, rest: true },
  ],
  async run(ctx) {
    const target = moderationGuard(ctx, PermissionsBitField.Flags.KickMembers);
    const reason = ctx.params.reason || 'No reason given';
    await target.kick(`${reason} · by ${ctx.user.tag}`);
    await dm(target.user, '👢 You were kicked', [`**Server:** ${ctx.guild.name}`, `**Reason:** ${cut(reason, 500)}`, '', 'You can join again if an invite is open.']);
    await logAction(ctx.guild, { action: 'Member kicked', emoji: '👢', moderator: ctx.user, target: target.user, reason, color: T.warning });
    return ctx.reply({ embeds: [ui.embed({ title: '👢 Kicked', description: `**${target.user.tag}** is out.\n**Reason:** ${cut(reason, 500)}`, color: T.warning, timestamp: true })] });
  },
};

const timeout = {
  name: 'timeout',
  aliases: ['mute'],
  description: 'Time out a member for a while.',
  usage: 'timeout @user 10m [reason]',
  category: 'Moderation',
  permission: 'staff',
  args: [
    { name: 'user', type: 'user', description: 'Member', required: true },
    { name: 'duration', type: 'string', description: 'For example 10m, 2h, 1d', required: true },
    { name: 'reason', type: 'string', description: 'Why', required: false, rest: true },
  ],
  async run(ctx) {
    const target = moderationGuard(ctx, PermissionsBitField.Flags.ModerateMembers);
    const ms = parseDuration(ctx.params.duration);
    if (!ms) throw new UsageError('Give a time like `10m`, `2h` or `1d`.');
    if (ms > 28 * 86400000) throw new UsageError('Discord allows 28 days at most.');
    const reason = ctx.params.reason || 'No reason given';
    await target.timeout(ms, `${reason} · by ${ctx.user.tag}`);
    await dm(target.user, '⏳ You were timed out', [`**Server:** ${ctx.guild.name}`, `**Time:** ${formatDuration(ms)}`, `**Reason:** ${cut(reason, 500)}`]);
    await logAction(ctx.guild, {
      action: 'Member timed out', emoji: '⏳', moderator: ctx.user, target: target.user, reason,
      extra: [{ name: '⏱️ Length', value: formatDuration(ms), inline: true }],
      color: T.warning,
    });
    return ctx.reply({ embeds: [ui.embed({ title: '⏳ Timed out', description: `**${target.user.tag}** is quiet for **${formatDuration(ms)}**.\n**Reason:** ${cut(reason, 500)}`, color: T.warning, timestamp: true })] });
  },
};

const warn = {
  name: 'warn',
  description: 'Warn a member. Three warns give a 1 hour timeout.',
  usage: 'warn @user <reason>',
  category: 'Moderation',
  permission: 'staff',
  args: [
    { name: 'user', type: 'user', description: 'Member', required: true },
    { name: 'reason', type: 'string', description: 'Why', required: true, rest: true },
  ],
  async run(ctx) {
    const target = moderationGuard(ctx, PermissionsBitField.Flags.ModerateMembers, { allowBot: true });
    const reason = ctx.params.reason;
    const id = db.addWarn(ctx.guild.id, target.id, ctx.user.id, reason);
    const count = db.countWarns(ctx.guild.id, target.id);

    let autoNote = '';
    if (count >= 3 && target.moderatable) {
      await target.timeout(60 * 60 * 1000, '3 warnings · automatic timeout').catch(() => null);
      autoNote = '\n⏳ **Auto timeout:** 1 hour (3 warns reached).';
    }

    await dm(target.user, '⚠️ You got a warning', [
      `**Server:** ${ctx.guild.name}`,
      `**Reason:** ${cut(reason, 500)}`,
      `**Warn ID:** \`${id}\``,
      `**Total warns:** ${count}/3`,
    ]);
    await logAction(ctx.guild, {
      action: 'Member warned', emoji: '⚠️', moderator: ctx.user, target: target.user, reason,
      extra: [{ name: '🆔 Warn ID', value: `\`${id}\``, inline: true }, { name: '🔢 Total', value: `${count}/3`, inline: true }],
      color: T.warning,
    });

    return ctx.reply({
      embeds: [ui.embed({
        title: '⚠️ Warning added',
        description: `**${target.user.tag}** now has **${count}** warn${count === 1 ? '' : 's'}.${autoNote}`,
        fields: [
          { name: '🆔 Warn ID', value: `\`${id}\``, inline: true },
          { name: '📝 Reason', value: cut(reason, 1024) },
        ],
        color: T.warning,
        timestamp: true,
      })],
    });
  },
};

const warns = {
  name: 'warns',
  aliases: ['warnings'],
  description: 'List the warns of a member.',
  usage: 'warns @user',
  category: 'Moderation',
  permission: 'staff',
  args: [{ name: 'user', type: 'user', description: 'Member', required: true }],
  async run(ctx) {
    const target = ctx.params.user;
    const list = db.getWarns(ctx.guild.id, target.id);
    if (!list.length) {
      return ctx.reply({ embeds: [ui.info(`**${target.user.tag}** has no warns.`, '✅ Clean record')] });
    }
    const lines = list.slice(0, 12).map((w) =>
      `🆔 \`${w.id}\` · <t:${Math.floor(w.created_at / 1000)}:d>\n📝 ${cut(w.reason, 160)}\n🛡️ <@${w.mod_id}>`,
    );
    return ctx.reply({
      embeds: [ui.embed({
        title: `⚠️ Warns of ${target.user.tag}`,
        description: `${list.length} warn${list.length === 1 ? '' : 's'}${list.length > 12 ? ' (newest 12 shown)' : ''}.`,
        fields: [{ name: '📋 List', value: cut(lines.join('\n\n'), 1024) }],
        thumbnail: target.user.displayAvatarURL(),
        color: T.warning,
        timestamp: true,
      })],
    });
  },
};

const unwarn = {
  name: 'unwarn',
  description: 'Remove one warn by its id.',
  usage: 'unwarn <warn id>',
  category: 'Moderation',
  permission: 'staff',
  args: [{ name: 'id', type: 'string', description: 'Warn id, for example k3f9qa', required: true }],
  async run(ctx) {
    const record = db.getWarnById(String(ctx.params.id).trim());
    if (!record || record.guild_id !== ctx.guild.id) {
      throw new UsageError('I cannot find a warn with that id in this server.');
    }
    db.removeWarn(record.id);
    await logAction(ctx.guild, {
      action: 'Warn removed', emoji: '🧹', moderator: ctx.user,
      target: { id: record.user_id, toString: () => `<@${record.user_id}>` },
      reason: `Warn \`${record.id}\` removed: ${record.reason}`,
      color: T.info,
    });
    const left = db.countWarns(ctx.guild.id, record.user_id);
    return ctx.reply({ embeds: [ui.ok(`Warn \`${record.id}\` is gone. <@${record.user_id}> now has **${left}** warn${left === 1 ? '' : 's'}.`, '🧹 Warn removed')] });
  },
};

const clear = {
  name: 'clear',
  aliases: ['purge'],
  description: 'Delete the last messages in this channel.',
  usage: 'clear <1-100>',
  category: 'Moderation',
  permission: 'staff',
  args: [{ name: 'amount', type: 'integer', description: 'How many messages', required: true, min: 1, max: 100 }],
  async run(ctx) {
    if (!botCan(ctx, PermissionsBitField.Flags.ManageMessages)) throw new UsageError('I need the **ManageMessages** permission here.');
    const amount = ctx.params.amount;
    const deleted = await ctx.channel.bulkDelete(amount, true);
    await logAction(ctx.guild, {
      action: 'Messages cleared', emoji: '🧽', moderator: ctx.user, target: null,
      reason: `${deleted.size} messages deleted in ${ctx.channel}.`,
      color: T.info,
    });
    const embed = ui.ok(`**${deleted.size}** message${deleted.size === 1 ? '' : 's'} deleted.`, '🧽 Channel cleaned');
    const reply = await ctx.reply({ embeds: [embed] });
    if (ctx.interaction) {
      setTimeout(() => reply.delete().catch(() => null), 5000);
    }
    return reply;
  },
};

/** "purge" as an alias is handled in the registry. */
const slowmode = {
  name: 'slowmode',
  aliases: ['slow'],
  description: 'Set channel slowmode in seconds. 0 turns it off.',
  usage: 'slowmode <seconds>',
  category: 'Moderation',
  permission: 'staff',
  args: [{ name: 'seconds', type: 'integer', description: '0 to 21600', required: true, min: 0, max: 21600 }],
  async run(ctx) {
    if (!botCan(ctx, PermissionsBitField.Flags.ManageChannels)) throw new UsageError('I need the **ManageChannels** permission here.');
    const seconds = ctx.params.seconds;
    await ctx.channel.setRateLimitPerUser(seconds, `By ${ctx.user.tag}`);
    await logAction(ctx.guild, {
      action: 'Slowmode changed', emoji: '🐢', moderator: ctx.user, target: null,
      reason: seconds ? `${ctx.channel}: ${seconds}s` : `${ctx.channel}: off`,
      color: T.info,
    });
    return ctx.reply({ embeds: [ui.ok(seconds ? `Slowmode is now **${seconds}s** in ${ctx.channel}.` : 'Slowmode is off.', '🐢 Slowmode')] });
  },
};

const lock = {
  name: 'lock',
  description: 'Stop everyone from sending messages here.',
  usage: 'lock [reason]',
  category: 'Moderation',
  permission: 'staff',
  args: [{ name: 'reason', type: 'string', description: 'Why', required: false, rest: true }],
  async run(ctx) {
    if (!botCan(ctx, PermissionsBitField.Flags.ManageChannels)) throw new UsageError('I need the **ManageChannels** permission here.');
    await ctx.channel.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: false }, { reason: `Lock by ${ctx.user.tag}` });
    await logAction(ctx.guild, {
      action: 'Channel locked', emoji: '🔒', moderator: ctx.user, target: null,
      reason: `${ctx.channel}. ${ctx.params.reason || ''}`.trim(),
      color: T.warning,
    });
    return ctx.reply({ embeds: [ui.embed({ title: '🔒 Locked', description: `${ctx.channel} is now read-only.`, color: T.warning })] });
  },
};

const unlock = {
  name: 'unlock',
  description: 'Let everyone send messages here again.',
  usage: 'unlock',
  category: 'Moderation',
  permission: 'staff',
  async run(ctx) {
    if (!botCan(ctx, PermissionsBitField.Flags.ManageChannels)) throw new UsageError('I need the **ManageChannels** permission here.');
    await ctx.channel.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: null }, { reason: `Unlock by ${ctx.user.tag}` });
    await logAction(ctx.guild, { action: 'Channel unlocked', emoji: '🔓', moderator: ctx.user, target: null, reason: String(ctx.channel), color: T.accent });
    return ctx.reply({ embeds: [ui.embed({ title: '🔓 Unlocked', description: `${ctx.channel} is open again.`, color: T.accent })] });
  },
};

const unban = {
  name: 'unban',
  description: 'Remove a ban by user ID.',
  usage: 'unban <user id> [reason]',
  category: 'Moderation',
  permission: 'staff',
  args: [
    { name: 'userid', type: 'string', description: 'The user ID or @user', required: true },
    { name: 'reason', type: 'string', description: 'Why', required: false, rest: true },
  ],
  async run(ctx) {
    if (!botCan(ctx, PermissionsBitField.Flags.BanMembers)) throw new UsageError('I need the **BanMembers** permission.');
    const raw = String(ctx.params.userid).trim();
    const id = (raw.match(/\d{15,25}/) || [])[0];
    if (!id) throw new UsageError('Give the user ID, for example `unban 123456789012345678`.');
    const existing = await ctx.guild.bans.fetch(id).catch(() => null);
    if (!existing) throw new UsageError('That user is not banned.');
    const reason = ctx.params.reason || 'No reason given';
    await ctx.guild.bans.remove(id, `${reason} · by ${ctx.user.tag}`);
    await logAction(ctx.guild, { action: 'Member unbanned', emoji: '♻️', moderator: ctx.user, target: existing.user, reason, color: T.accent });
    return ctx.reply({ embeds: [ui.ok(`**${existing.user.tag}** is unbanned.`, '♻️ Unbanned')] });
  },
};

const softban = {
  name: 'softban',
  description: 'Ban and unban at once, to delete the recent messages.',
  usage: 'softban @user [reason]',
  category: 'Moderation',
  permission: 'staff',
  args: [
    { name: 'user', type: 'user', description: 'Member', required: true },
    { name: 'reason', type: 'string', description: 'Why', required: false, rest: true },
  ],
  async run(ctx) {
    const target = moderationGuard(ctx, PermissionsBitField.Flags.BanMembers);
    const reason = ctx.params.reason || 'No reason given';
    await target.ban({ deleteMessageSeconds: 7 * 86400, reason: `Softban · ${reason} · by ${ctx.user.tag}` });
    await ctx.guild.bans.remove(target.id, 'Softban: messages removed');
    await dm(target.user, '🧹 You were removed', [`**Server:** ${ctx.guild.name}`, `**Reason:** ${cut(reason, 500)}`, '', 'Your recent messages were removed. You can join again.']);
    await logAction(ctx.guild, { action: 'Member softbanned', emoji: '🧹', moderator: ctx.user, target: target.user, reason, color: T.warning });
    return ctx.reply({ embeds: [ui.embed({ title: '🧹 Softbanned', description: `**${target.user.tag}** is out and the last 7 days of messages are gone.`, color: T.warning })] });
  },
};

const note = {
  name: 'note',
  description: 'Save a private staff note about a member.',
  usage: 'note @user <text>',
  category: 'Moderation',
  permission: 'staff',
  args: [
    { name: 'user', type: 'user', description: 'Member', required: true },
    { name: 'text', type: 'string', description: 'The note', required: true, rest: true },
  ],
  async run(ctx) {
    const target = ctx.params.user;
    const text = ctx.params.text;
    const id = db.addUserNote(ctx.guild.id, target.id, ctx.user.id, text);
    await logAction(ctx.guild, {
      action: 'Staff note added', emoji: '📝', moderator: ctx.user, target: target.user,
      reason: text,
      extra: [{ name: '🆔 Note ID', value: `\`${id}\``, inline: true }],
      color: T.info,
    });
    return ctx.reply({ embeds: [ui.ok(`Note \`${id}\` saved for **${target.user.tag}**. Only staff can see it.`, '📝 Note saved')] });
  },
};

module.exports = [ban, kick, timeout, warn, warns, unwarn, clear, slowmode, lock, unlock, unban, softban, note];
