'use strict';

/**
 * Member events: welcome, goodbye, autorole and the stats channel.
 */

const { ChannelType } = require('discord.js');
const config = require('./config');
const db = require('./db');
const ui = require('./ui');
const { logError } = require('./utils');

const T = config.theme;

async function channelById(guild, id) {
  if (!id) return null;
  return guild.channels.cache.get(id) || (await guild.channels.fetch(id).catch(() => null));
}

/** Welcome embed + autorole when a member joins. */
async function onMemberAdd(member) {
  try {
    const settings = db.getSettings(member.guild.id);

    if (settings.autorole) {
      const role = member.guild.roles.cache.get(settings.autorole);
      if (role && member.guild.members.me?.roles.highest.comparePositionTo(role) > 0) {
        await member.roles.add(role, 'Pulse autorole').catch(() => null);
      }
    }

    const channel = await channelById(member.guild, settings.welcome_channel);
    if (!channel || channel.type !== ChannelType.GuildText) return;

    const count = member.guild.memberCount;
    const embed = ui.embed({
      title: '👋 Welcome to 4VILL LABS',
      description: [
        `${member} just joined. Welcome!`,
        '',
        'Read the rules, then say hello.',
        'Need a website, an app or an automation? Open a ticket.',
      ].join('\n'),
      fields: [
        { name: '👤 Member', value: `${member.user.tag}`, inline: true },
        { name: '📊 Members', value: `#${count}`, inline: true },
        { name: '🕒 Joined', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`, inline: true },
      ],
      thumbnail: member.user.displayAvatarURL({ size: 256 }),
      color: T.accent,
      timestamp: true,
    });
    await channel.send({ content: `${member}`, embeds: [embed] });
  } catch (err) {
    logError('welcome', err);
  }
}

/** Goodbye embed when a member leaves. */
async function onMemberRemove(member) {
  try {
    if (!member.guild) return;
    const settings = db.getSettings(member.guild.id);
    const channel = await channelById(member.guild, settings.goodbye_channel);
    if (!channel || channel.type !== ChannelType.GuildText) return;

    const embed = ui.embed({
      title: '👋 Goodbye',
      description: `**${member.user.tag}** left 4VILL LABS.`,
      fields: [
        { name: '👤 Member', value: `${member.user.tag}`, inline: true },
        { name: '📊 Members', value: `${member.guild.memberCount}`, inline: true },
      ],
      thumbnail: member.user.displayAvatarURL({ size: 256 }),
      color: T.dark,
      timestamp: true,
    });
    await channel.send({ embeds: [embed] });
  } catch (err) {
    logError('goodbye', err);
  }
}

/** Rename the stats channel with live numbers. Runs every 10 minutes. */
async function updateStats(client) {
  for (const guild of client.guilds.cache.values()) {
    try {
      const settings = db.getSettings(guild.id);
      if (!settings.stats_channel) continue;
      const channel = guild.channels.cache.get(settings.stats_channel);
      if (!channel) continue;
      const members = guild.memberCount;
      const online = guild.members.cache.filter((m) => m.presence && m.presence.status !== 'offline').size;
      const name = `📊 Members: ${members}${online ? ` · Online: ${online}` : ''}`.slice(0, 100);
      if (channel.name !== name) await channel.setName(name, 'Pulse stats').catch(() => null);
    } catch (err) {
      logError('stats', err);
    }
  }
}

module.exports = { onMemberAdd, onMemberRemove, updateStats };
