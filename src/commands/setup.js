'use strict';

/**
 * /setup  - makes the roles and channels Pulse needs, in one click.
 * /prefix - lets the owner set any prefix, or no prefix at all.
 */

const {
  ChannelType,
  PermissionsBitField,
} = require('discord.js');
const config = require('../config');
const db = require('../db');
const ui = require('../ui');
const { isOwner, cut } = require('../utils');

const ROLE_PLANS = [
  {
    name: 'Owner',
    color: 0xe6b800,
    permissions: ['Administrator'],
    hoist: true,
  },
  {
    name: 'Admin',
    color: 0xff6b6b,
    permissions: ['ManageGuild', 'KickMembers', 'BanMembers', 'ModerateMembers', 'ManageMessages', 'ManageChannels', 'ManageRoles', 'ViewAuditLog'],
    hoist: true,
  },
  {
    name: 'Moderator',
    color: 0x2ee6c5,
    permissions: ['KickMembers', 'ModerateMembers', 'ManageMessages', 'ViewAuditLog', 'ReadMessageHistory'],
    hoist: true,
  },
  {
    name: 'Team',
    color: 0x3ba7b5,
    permissions: ['ManageMessages', 'ReadMessageHistory', 'EmbedLinks', 'AttachFiles', 'AddReactions'],
    hoist: true,
  },
];

const setup = {
  name: 'setup',
  description: 'Create the Pulse roles, categories and channels.',
  usage: 'setup',
  category: 'Setup',
  permission: 'admin',
  async run(ctx) {
    const guild = ctx.guild;
    await ctx.defer();

    const made = { roles: [], channels: [], reused: [] };

    // 1. Roles
    for (const plan of ROLE_PLANS) {
      let role = guild.roles.cache.find((r) => r.name.toLowerCase() === plan.name.toLowerCase());
      if (role) {
        made.reused.push(`role ${plan.name}`);
      } else {
        role = await guild.roles.create({
          name: plan.name,
          color: plan.color,
          hoist: plan.hoist,
          reason: 'Pulse /setup',
          permissions: PermissionsBitField.resolve(plan.permissions),
        });
        made.roles.push(role.name);
      }
    }

    // Autorole: a plain Member role, so new people get a base role.
    let memberRole = guild.roles.cache.find((r) => r.name.toLowerCase() === 'member');
    if (!memberRole) {
      memberRole = await guild.roles.create({
        name: 'Member',
        color: 0x6b8f91,
        reason: 'Pulse /setup: autorole',
        permissions: [],
      });
      made.roles.push('Member');
    } else {
      made.reused.push('role Member');
    }

    // 2. Categories and channels
    async function ensureCategory(name) {
      let category = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name.toLowerCase() === name.toLowerCase());
      if (!category) {
        category = await guild.channels.create({ name, type: ChannelType.GuildCategory, reason: 'Pulse /setup' });
        made.channels.push(`category ${name}`);
      } else {
        made.reused.push(`category ${name}`);
      }
      return category;
    }

    async function ensureText(name, category, topic) {
      let channel = guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === name);
      if (!channel) {
        channel = await guild.channels.create({
          name,
          type: ChannelType.GuildText,
          parent: category?.id,
          topic,
          reason: 'Pulse /setup',
        });
        made.channels.push(`#${name}`);
      } else {
        made.reused.push(`#${name}`);
      }
      return channel;
    }

    const ticketCategory = await ensureCategory('tickets');
    const staffCategory = await ensureCategory('staff');
    const communityCategory = await ensureCategory('community');

    const modLog = await ensureText('mod-logs', staffCategory, 'Pulse writes every moderation action here.');
    const ticketLog = await ensureText('ticket-logs', staffCategory, 'Pulse writes ticket transcripts here.');
    const welcome = await ensureText('welcome', communityCategory, 'Welcome new members.');
    const goodbye = await ensureText('goodbye', communityCategory, 'Say goodbye to members who leave.');

    // Stats channel: one voice channel Pulse renames with live counts.
    let stats = guild.channels.cache.find((c) => c.name.startsWith('📊') && c.type === ChannelType.GuildVoice);
    if (!stats) {
      stats = await guild.channels.create({
        name: '📊 Members: 0',
        type: ChannelType.GuildVoice,
        parent: staffCategory?.id,
        reason: 'Pulse /setup',
        permissionOverwrites: [
          { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.Connect] },
        ],
      });
      made.channels.push('stats voice');
    } else {
      made.reused.push('stats voice');
    }

    // 3. Save the settings
    db.setSettings(guild.id, {
      ticket_category: ticketCategory.id,
      ticket_log: ticketLog.id,
      mod_log: modLog.id,
      welcome_channel: welcome.id,
      goodbye_channel: goodbye.id,
      stats_channel: stats.id,
      autorole: memberRole.id,
    });

    const embed = ui.embed({
      title: '✅ Pulse is set up',
      description: 'Roles and channels are ready. Staff can now use every command.',
      fields: [
        {
          name: '🛡️ Roles',
          value: made.roles.length ? made.roles.map((r) => `\`${r}\``).join(' · ') : 'All roles already existed.',
        },
        {
          name: '📁 Channels',
          value: made.channels.length ? made.channels.map((c) => `\`${c}\``).join(' · ') : 'All channels already existed.',
        },
        {
          name: '⚙️ Next step',
          value: [
            '1. Staff run `/ticket panel` in a channel to post the ticket panel.',
            '2. Give your staff the **Moderator** or **Admin** role.',
            '3. Bot role must be **above** the roles it manages.',
          ].join('\n'),
        },
      ],
      color: config.theme.accent,
      thumbnail: ctx.client.user.displayAvatarURL(),
      timestamp: true,
    });

    if (ctx.interaction) return ctx.interaction.editReply({ embeds: [embed] });
    return ctx.channel.send({ embeds: [embed] });
  },
};

const prefix = {
  name: 'prefix',
  description: 'Set the text command prefix. Empty means no prefix.',
  usage: 'prefix <symbol|none>',
  category: 'Setup',
  permission: 'owner',
  args: [
    {
      name: 'value',
      type: 'string',
      description: 'For example ; or ! or "none" for no prefix',
      required: true,
      maxLength: 3,
    },
  ],
  async run(ctx) {
    const raw = String(ctx.params.value || '').trim();
    const value = ['none', 'off', 'empty', 'no'].includes(raw.toLowerCase()) ? '' : raw;

    if (value.length > 3) return ctx.reply({ embeds: [ui.error('Use 1 to 3 characters.')] });
    if (value && /\s/.test(value)) return ctx.reply({ embeds: [ui.error('A prefix cannot contain a space.')] });

    db.setSettings(ctx.guild.id, { prefix: value });

    const example = value ? `${value}ban @user` : 'ban @user';
    return ctx.reply({
      embeds: [
        ui.ok(
          [
            value ? `**Prefix:** \`${value}\`` : '**Prefix:** none',
            `**Example:** \`${example}\``,
            '',
            'Slash commands always work, with or without a prefix.',
          ].join('\n'),
          '✅ Prefix saved',
        ),
      ],
    });
  },
};

module.exports = [setup, prefix];
