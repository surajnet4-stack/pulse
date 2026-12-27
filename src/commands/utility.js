'use strict';

/**
 * Utility commands: help, ping, about, projects, status, faq and ask.
 */

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ChannelType,
  PermissionsBitField,
} = require('discord.js');
const config = require('../config');
const db = require('../db');
const ui = require('../ui');
const { getStatus, countProjects, checkSites } = require('../status');
const { getFaq, ask } = require('../ai');
const { cut, resolveChannel, isOwner, isStaff, UsageError } = require('../utils');

const BADGES = { finished: '🟢 Finished', ongoing: '🟡 Ongoing', pending: '⚪ Pending' };

function badge(status) {
  const key = String(status || '').toLowerCase();
  if (key === 'finished' || key === 'done' || key === 'live') return BADGES.finished;
  if (key === 'pending' || key === 'planned') return BADGES.pending;
  return BADGES.ongoing;
}

const help = {
  name: 'help',
  aliases: ['h', 'commands'],
  description: 'Show every Pulse command.',
  usage: 'help [command]',
  category: 'Utility',
  args: [{ name: 'command', type: 'string', description: 'One command to look at', required: false }],
  async run(ctx) {
    const registry = ctx.registry;
    const settings = db.getSettings(ctx.guild.id);
    const prefix = settings.prefix === null ? config.defaultPrefix : settings.prefix;

    if (ctx.params.command) {
      const cmd = registry.find(ctx.params.command);
      if (!cmd) return ctx.reply({ embeds: [ui.error(`I do not know **${cut(ctx.params.command, 40)}**.`)] });
      const lines = [
        `**${cmd.description}**`,
        '',
        `**Use:** \`${cmd.usage || cmd.name}\``,
        `**Slash:** \`/${cmd.name}\``,
        `**Who:** ${cmd.permission === 'owner' ? 'Server owner' : cmd.permission === 'admin' ? 'Admins' : cmd.permission === 'staff' ? 'Staff' : 'Everyone'}`,
      ];
      if (cmd.aliases?.length) lines.push(`**Also:** ${cmd.aliases.map((a) => `\`${a}\``).join(', ')}`);
      if (cmd.args?.length) {
        lines.push('', '**Options:**');
        for (const arg of cmd.args) lines.push(`• \`${arg.name}\` — ${arg.description}${arg.required ? '' : ' (optional)'}`);
      }
      return ctx.reply({ embeds: [ui.embed({ title: `📖 ${cmd.name}`, description: lines.join('\n') })] });
    }

    const groups = new Map();
    for (const cmd of registry.all()) {
      if (!groups.has(cmd.category)) groups.set(cmd.category, []);
      groups.get(cmd.category).push(cmd);
    }
    const fields = [...groups.entries()].map(([category, commands]) => ({
      name: category,
      value: commands.map((c) => `\`${c.name}\``).join(' · '),
    }));

    const prefixText = prefix === '' ? 'No prefix. Just type the command word, for example `ban @user`.' : `Prefix: \`${prefix}\` — for example \`${prefix}help\``;
    const embed = ui.embed({
      title: '📖 Pulse commands',
      description: `${prefixText}\nSlash commands always work: type \`/\` and pick a command.`,
      fields,
      thumbnail: ctx.client.user.displayAvatarURL(),
      image: ui.attached('banner.png'),
    });
    return ctx.reply({ embeds: [embed], files: [ui.asset('banner.png')] });
  },
};

const ping = {
  name: 'ping',
  description: 'Check that Pulse is awake.',
  usage: 'ping',
  category: 'Utility',
  async run(ctx) {
    const started = Date.now();
    const reply = await ctx.reply({
      embeds: [ui.embed({ title: '📡 Pinging…', description: 'One moment.' })],
    });
    const roundTrip = Date.now() - started;
    const embed = ui.embed({
      title: '📡 Pulse is awake',
      fields: [
        { name: '⚡ Round trip', value: `${roundTrip} ms`, inline: true },
        { name: '🛰️ Gateway', value: `${Math.round(ctx.client.ws.ping)} ms`, inline: true },
        { name: '⏱️ Uptime', value: `<t:${Math.floor((ctx.client.readyTimestamp || Date.now()) / 1000)}:R>`, inline: true },
      ],
      thumbnail: ctx.client.user.displayAvatarURL(),
    });
    if (ctx.interaction) return reply.edit({ embeds: [embed] });
    return reply.edit({ embeds: [embed] });
  },
};

const about = {
  name: 'about',
  aliases: ['frz'],
  description: 'Who Frz is and what he builds.',
  usage: 'about',
  category: 'Utility',
  async run(ctx) {
    const status = await getStatus();
    const projects = (status.projects || []).slice(0, 4)
      .map((p) => `🚀 **${p.name}** — ${p.url ? `[open](${p.url})` : 'link soon'}`)
      .join('\n');

    const embed = ui.embed({
      title: 'Pulse · Made by Frz',
      description: [
        'Pulse is the bot of **4VILL LABS**. Clean tools for a small, serious server.',
        '',
        '**Frz (Suraj)** is a solo maker. He builds **business apps**, **automations**, **websites** and **tools** for small businesses.',
        'He runs 4VILL LABS and answers every request himself.',
      ].join('\n'),
      fields: [
        { name: '🧑‍💻 Maker', value: 'Frz (Suraj) — owner of 4VILL LABS', inline: true },
        { name: '🛠️ Builds', value: 'Business apps · Automations · Websites · Tools', inline: true },
        { name: '🚀 Big projects', value: projects || 'See /projects' },
        { name: '📬 Contact', value: 'Email **suraj.net4@gmail.com**\nDiscord **.4vil_**', inline: false },
      ],
      image: ui.attached('banner.png'),
      thumbnail: ui.attached('logo.png'),
      color: config.theme.accent,
    });
    return ctx.reply({ embeds: [embed], files: [ui.asset('logo.png'), ui.asset('banner.png')] });
  },
};

const projects = {
  name: 'projects',
  aliases: ['work'],
  description: 'Every project with its status and link.',
  usage: 'projects',
  category: 'Utility',
  async run(ctx) {
    const status = await getStatus();
    const counts = countProjects(status.projects);
    const fields = (status.projects || []).slice(0, 20).map((p) => ({
      name: `${badge(p.status).split(' ')[0]} ${p.name}`,
      value: `${badge(p.status)}\n${cut(p.description, 160)}${p.url ? `\n🔗 [Open project](${p.url})` : ''}`,
      inline: true,
    }));
    const embed = ui.embed({
      title: '🚀 Projects',
      description: [
        `**${counts.total}** projects · 🟢 ${counts.finished} finished · 🟡 ${counts.ongoing} ongoing · ⚪ ${counts.pending} pending`,
        status.updated ? `_Last update: ${status.updated}_` : '',
      ].filter(Boolean).join('\n'),
      fields: fields.length ? fields : [{ name: '📦 Empty', value: 'status.json has no projects yet.' }],
      thumbnail: ui.attached('logo.png'),
    });
    return ctx.reply({ embeds: [embed], files: [ui.asset('logo.png')] });
  },
};

const statusCommand = {
  name: 'status',
  aliases: ['uptime'],
  description: 'Project counts and live uptime of the sites.',
  usage: 'status',
  category: 'Utility',
  async run(ctx) {
    await ctx.defer();
    const status = await getStatus();
    const counts = countProjects(status.projects);
    const sites = await checkSites(status.sites || []);

    const siteLines = sites.length
      ? sites.map((s) => `${s.up ? '🟢 Up' : '🔴 Down'} · **${s.name}** — ${s.latency} ms${s.up ? '' : ` (${s.code})`}`)
      : ['No sites in status.json yet.'];
    const projectLines = (status.projects || []).slice(0, 10).map((p) => `${badge(p.status).split(' ')[0]} **${p.name}** — ${badge(p.status)}`);

    const embed = ui.embed({
      title: '📊 Pulse status',
      description: [
        `**Projects:** ${counts.total} total · 🟢 ${counts.finished} finished · 🟡 ${counts.ongoing} ongoing · ⚪ ${counts.pending} pending`,
        `**Bot uptime:** <t:${Math.floor((ctx.client.readyTimestamp || Date.now()) / 1000)}:R>`,
      ].join('\n'),
      fields: [
        { name: '🌐 Sites', value: cut(siteLines.join('\n'), 1024) },
        { name: '🗂️ Projects', value: cut(projectLines.join('\n') || 'None yet', 1024) },
      ],
      thumbnail: ctx.client.user.displayAvatarURL(),
      timestamp: true,
    });

    if (ctx.interaction) return ctx.interaction.editReply({ embeds: [embed] });
    return ctx.channel.send({ embeds: [embed] });
  },
};

const faq = {
  name: 'faq',
  description: 'Common questions about Frz and his prices.',
  usage: 'faq',
  category: 'Utility',
  async run(ctx) {
    const data = getFaq();
    const questions = data.questions || [];

    const embed = ui.embed({
      title: '❓ Questions about Frz',
      description: [
        'Pick a question below. Every answer comes from the Pulse FAQ file.',
        '',
        `**Who:** ${cut(data.about, 300)}`,
        `**Sells:** ${(data.sells || []).join(' · ')}`,
        '**Prices:** See the buttons or run `/ask`.',
      ].join('\n'),
      fields: [
        { name: '💻 One-page site', value: 'Rs 499 · first month free · then Rs 100 per change or edit', inline: false },
        { name: '🌐 Host and domain', value: 'Optional. Use your own, or Frz sets it up. The client pays the yearly domain fee.', inline: false },
        { name: '⚙️ Apps, automations, tools', value: 'Priced on request. Describe the job and get a price.', inline: false },
        { name: '📬 Contact', value: 'Email **suraj.net4@gmail.com** · Discord **.4vil_**', inline: false },
      ],
      thumbnail: ui.attached('logo.png'),
    });

    const rows = [];
    const buttons = questions.slice(0, 8).map((q) =>
      new ButtonBuilder()
        .setCustomId(`faq:q:${questions.indexOf(q)}`)
        .setLabel(cut(q.question, 78))
        .setStyle(ButtonStyle.Secondary),
    );
    for (let i = 0; i < buttons.length; i += 4) {
      rows.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 4)));
    }
    if (questions.length) {
      rows.push(
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('faq:menu')
            .setPlaceholder('More questions…')
            .addOptions(questions.slice(0, 25).map((q, i) => ({
              label: cut(q.question, 100),
              value: String(i),
              emoji: '❔',
            }))),
        ),
      );
    }
    return ctx.reply({ embeds: [embed], components: rows, files: [ui.asset('logo.png')] });
  },
};

const askCommand = {  name: 'ask',
  aliases: ['question'],
  description: 'Ask the AI a question. It answers only from the FAQ file.',
  usage: 'ask <question>',
  category: 'Utility',
  args: [{ name: 'question', type: 'string', description: 'Your question', required: true, rest: true }],
  async run(ctx) {
    const question = (ctx.params.question || '').trim();
    if (question.length < 3) return ctx.reply({ embeds: [ui.error('Write a question first. Example: `ask What does a website cost?`')] });

    // Keep the channel friendly: show that Pulse is thinking.
    let loading;
    if (ctx.interaction) {
      await ctx.interaction.deferReply();
    } else {
      loading = await ctx.channel.send({ embeds: [ui.embed({ title: '🤔 Thinking…', description: 'Pulse is reading the FAQ.', color: config.theme.info })] });
    }

    const result = await ask(question);
    const embed = ui.embed({
      title: '💬 Answer',
      description: result.text,
      fields: [{ name: '❔ Your question', value: cut(question, 500) }],
      color: result.offline ? config.theme.warning : config.theme.accent,
      thumbnail: ctx.client.user.displayAvatarURL(),
    });

    if (ctx.interaction) return ctx.interaction.editReply({ embeds: [embed] });
    if (loading) return loading.edit({ embeds: [embed] });
    return ctx.channel.send({ embeds: [embed] });
  },
};

/**
 * Auto-reply to questions in a support channel? No - Pulse stays quiet
 * unless it is mentioned or asked. This keeps the server clean.
 */

/**
 * /say <text> [#channel]
 * Posts a plain message as Pulse. No embed and no footer.
 * Owner and staff only.
 */
const say = {
  name: 'say',
  description: 'Post a message as Pulse.',
  usage: 'say <text> [#channel]',
  category: 'Utility',
  slashBuilder: (builder) => builder
    .addStringOption((o) => o
      .setName('message')
      .setDescription('What Pulse should say')
      .setRequired(true)
      .setMaxLength(2000))
    .addChannelOption((o) => o
      .setName('channel')
      .setDescription('Where to post it (default: this channel)')
      .setRequired(false)
      .addChannelTypes(ChannelType.GuildText)),
  parseSlash(interaction) {
    const picked = interaction.options.getChannel('channel');
    const channel = picked
      ? interaction.guild.channels.cache.get(picked.id) || null
      : null;
    return { message: interaction.options.getString('message') || '', channel };
  },
  parseText(ctx) {
    // "say hello there #general" - a trailing channel mention is optional.
    let text = String(ctx.rest || '').trim();
    let channel = null;
    const match = text.match(/<#(\d{15,25})>\s*$/);
    if (match) {
      channel = ctx.guild.channels.cache.get(match[1]) || null;
      text = text.slice(0, match.index).trim();
    }
    return { message: text, channel };
  },
  async run(ctx) {
    if (!isOwner(ctx.member) && !isStaff(ctx.member)) {
      if (ctx.interaction) {
        return ctx.interaction.reply({ content: 'You cannot use this command.', ephemeral: true });
      }
      const sent = await ctx.channel.send({ content: 'You cannot use this command.' }).catch(() => null);
      if (sent) setTimeout(() => sent.delete().catch(() => null), 6000);
      return sent;
    }

    const text = String(ctx.params.message || '').trim();
    if (!text) throw new UsageError('Write the message first.\n**Example:** `say Welcome to 4VILL LABS.`');

    const target = ctx.params.channel || ctx.channel;
    if (!target || target.type !== ChannelType.GuildText) throw new UsageError('Pick a normal text channel.');
    if (target.guild && target.guild.id !== ctx.guild.id) throw new UsageError('Pick a channel of this server.');

    const me = ctx.guild.members.me;
    if (!me || !target.permissionsFor(me)?.has(PermissionsBitField.Flags.SendMessages)) {
      throw new UsageError(`I cannot send messages in ${target}.`);
    }

    await target.send({ content: text });

    if (ctx.interaction) return ctx.interaction.reply({ content: 'Sent.', ephemeral: true });
    const done = await ctx.channel.send({ content: 'Sent.' }).catch(() => null);
    if (done) setTimeout(() => done.delete().catch(() => null), 5000);
    return done;
  },
};

module.exports = [help, ping, about, projects, statusCommand, faq, askCommand, say];
