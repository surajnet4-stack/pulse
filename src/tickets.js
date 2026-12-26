'use strict';

/**
 * Ticket runtime: the panel, the form, the private channel and its buttons.
 * Everything is saved in SQLite, so an open ticket survives a restart.
 */

const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  PermissionsBitField,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const config = require('./config');
const db = require('./db');
const ui = require('./ui');
const { TICKET_TYPES, getType } = require('./ticket-types');
const { createTranscript } = require('./transcript');
const { cut, logError } = require('./utils');

const T = config.theme;
const STAFF_ROLE_NAMES = ['owner', 'admin', 'moderator', 'team'];

const PRIORITIES = [
  { key: 'low', label: '🟢 Low', color: T.info },
  { key: 'normal', label: '🔵 Normal', color: T.accent },
  { key: 'high', label: '🟠 High', color: T.warning },
  { key: 'urgent', label: '🔴 Urgent', color: T.danger },
];

function priorityInfo(key) {
  return PRIORITIES.find((p) => p.key === key) || PRIORITIES[1];
}

/* --------------------------------------------------------------------- panel */

function buildPanel() {
  const embed = ui.embed({
    title: '🎫 4VILL LABS · Support',
    description: [
      'Need a website, an app, an automation or a fix? Open a ticket.',
      'Pick the type below. One short form, then a private channel with Frz and the team.',
      '',
      TICKET_TYPES.map((type) => `${type.emoji} **${type.label}** — ${type.description}`).join('\n'),
      '',
      '**Prices** — a one-page gym or shop site is Rs 499 with the first month free, then Rs 100 per change. Apps, automations and tools are priced on request.',
    ].join('\n'),
    fields: [
      { name: '📬 Contact', value: 'Email **suraj.net4@gmail.com** · Discord **.4vil_**', inline: false },
      { name: '🔒 Privacy', value: 'Only you, Frz and the staff team can see your ticket.', inline: false },
    ],
    image: ui.attached('banner.png'),
    thumbnail: ui.attached('logo.png'),
    color: T.accent,
  });

  const select = new StringSelectMenuBuilder()
    .setCustomId('ticket:open')
    .setPlaceholder('Choose a ticket type…')
    .addOptions(TICKET_TYPES.map((type) => ({
      label: type.label,
      value: type.key,
      description: cut(type.description, 100),
      emoji: type.emoji,
    })));

  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(select)],
    files: [ui.asset('logo.png'), ui.asset('banner.png')],
  };
}

/* --------------------------------------------------------------------- modal */

function buildModal(typeKey) {
  const type = getType(typeKey);
  if (!type) return null;
  const modal = new ModalBuilder()
    .setCustomId(`ticket:modal:${type.key}`)
    .setTitle(`${type.label} · short form`.slice(0, 45));

  type.questions.forEach((question, index) => {
    const input = new TextInputBuilder()
      .setCustomId(`q${index}`)
      .setLabel(question.label.slice(0, 45))
      .setPlaceholder((question.placeholder || '').slice(0, 100))
      .setStyle(question.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(Boolean(question.required))
      .setMaxLength(question.paragraph ? 900 : 200);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
  });
  return modal;
}

/* ------------------------------------------------------------------ ticket UI */

function ticketEmbed(ticket, extra = {}) {
  const type = getType(ticket.type);
  const priority = priorityInfo(ticket.priority);
  const notes = db.getTicketNotes(ticket.id);
  const fields = [
    { name: '🎟️ Type', value: `${type?.emoji || '🎫'} ${type?.label || ticket.type}`, inline: true },
    { name: '👤 Member', value: `<@${ticket.user_id}>`, inline: true },
    { name: '🚦 Priority', value: priority.label, inline: true },
    { name: '🛡️ Claimed by', value: ticket.claimed_by ? `<@${ticket.claimed_by}>` : 'Not claimed yet', inline: true },
    { name: '🆔 Ticket', value: `\`${ticket.id}\``, inline: true },
    { name: '🕒 Opened', value: `<t:${Math.floor(ticket.created_at / 1000)}:R>`, inline: true },
  ];
  if (extra.answers?.length) fields.push({ name: '📝 Answers', value: cut(extra.answers.join('\n'), 1024) });
  if (notes.length) {
    const noteText = notes.slice(-5).map((n) => `• <@${n.author_id}>: ${cut(n.text, 180)}`).join('\n');
    fields.push({ name: '🗒️ Staff notes', value: cut(noteText, 1024) });
  }

  return ui.embed({
    title: extra.title || `🎫 ${type?.label || 'Ticket'}`,
    description: extra.description || (type?.intro || 'A staff member will reply soon.'),
    fields,
    color: priority.color,
    thumbnail: ui.attached('logo.png'),
    timestamp: true,
  });
}

function ticketComponents(ticket) {
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket:claim:${ticket.id}`)
      .setLabel(ticket.claimed_by ? 'Claimed' : 'Claim')
      .setEmoji('🙋')
      .setStyle(ButtonStyle.Success)
      .setDisabled(Boolean(ticket.claimed_by)),
    new ButtonBuilder()
      .setCustomId(`ticket:note:${ticket.id}`)
      .setLabel('Add note')
      .setEmoji('🗒️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`ticket:close:${ticket.id}`)
      .setLabel('Close')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger),
  );

  const priority = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`ticket:priority:${ticket.id}`)
      .setPlaceholder('Set priority…')
      .addOptions(PRIORITIES.map((p) => ({ label: p.label, value: p.key, description: `Priority: ${p.key}` }))),
  );

  return [buttons, priority];
}

/* ------------------------------------------------------------ open a ticket */

async function createTicketChannel(interaction, typeKey) {
  const guild = interaction.guild;
  const member = interaction.member;
  const type = getType(typeKey);
  const settings = db.getSettings(guild.id);

  // Channel creation can take more than 3 seconds, so answer at once.
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ ephemeral: true });
  }

  if (!type) {
    return interaction.editReply({ embeds: [ui.error('That ticket type is not available.')] });
  }
  if (!settings.ticket_category) {
    return interaction.editReply({ embeds: [ui.error('Tickets are not set up yet. An admin must run `/setup` first.')] });
  }

  const category = guild.channels.cache.get(settings.ticket_category);
  if (!category) {
    return interaction.editReply({ embeds: [ui.error('The ticket category is missing. An admin must run `/setup` again.')] });
  }

  const existing = guild.channels.cache.find(
    (c) => c.type === ChannelType.GuildText && c.topic === `pulse-ticket:${member.id}` && c.parentId === category.id,
  );
  if (existing) {
    return interaction.editReply({ embeds: [ui.info(`You already have a ticket open: ${existing}. Please use that one.`, '🎫 Open ticket')] });
  }

  const answers = type.questions.map((question, index) => {
    const value = interaction.fields.getTextInputValue(`q${index}`) || '';
    return `${question.label}\n> ${value.trim() ? cut(value.trim().replace(/\n/g, '\n> '), 400) : '_no answer_'}`;
  });

  const number = (settings.ticket_count || 0) + 1;
  const safeName = member.user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'user';

  const staffRoles = guild.roles.cache.filter((r) => STAFF_ROLE_NAMES.includes(r.name.toLowerCase()));

  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionsBitField.Flags.ViewChannel],
    },
    {
      id: member.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AddReactions,
      ],
      deny: [PermissionsBitField.Flags.EmbedLinks], // staff can send embeds, members cannot
    },
    {
      id: guild.members.me.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageChannels,
        PermissionsBitField.Flags.ManageMessages,
      ],
    },
  ];

  for (const role of staffRoles.values()) {
    overwrites.push({
      id: role.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
        PermissionsBitField.Flags.AttachFiles,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.ManageMessages,
      ],
    });
  }

  const channel = await guild.channels.create({
    name: `ticket-${number}-${safeName}`.slice(0, 90),
    type: ChannelType.GuildText,
    parent: category.id,
    topic: `pulse-ticket:${member.id}`,
    permissionOverwrites: overwrites,
    reason: `Pulse ticket by ${member.user.tag}`,
  });

  const ticketId = db.createTicket(guild.id, channel.id, member.id, type.key);
  let ticket = db.getTicket(ticketId);

  const files = [ui.asset('logo.png')];
  const message = await channel.send({
    content: `<@${member.id}>`,
    embeds: [ticketEmbed(ticket, { answers })],
    components: ticketComponents(ticket),
    files,
  });
  db.updateTicket(ticketId, { message_id: message.id });
  ticket = db.getTicket(ticketId);

  await channel.send({
    embeds: [ui.embed({
      title: '👋 Welcome to your ticket',
      description: [
        'Send any details here: text, images, GIFs and files are all welcome.',
        'A staff member will claim the ticket and reply here.',
        '',
        '**Prices** — one-page gym or shop site: Rs 499, first month free, then Rs 100 per change. Apps, automations and tools: price on request.',
        '**Close it** with the 🔒 Close button when you are done.',
      ].join('\n'),
      color: T.dark,
    })],
  });

  await interaction.editReply({
    embeds: [ui.ok(`Your ticket is open: ${channel}`, '🎫 Ticket created')],
  });

  return channel;
}

/* ------------------------------------------------------------------- actions */

async function handleClaim(interaction, ticket) {
  if (!isStaffMember(interaction.member)) {
    return interaction.reply({ embeds: [ui.error('Only staff can claim a ticket.')], ephemeral: true });
  }
  if (ticket.claimed_by) {
    return interaction.reply({ embeds: [ui.info(`This ticket is already claimed by <@${ticket.claimed_by}>.`)], ephemeral: true });
  }
  db.updateTicket(ticket.id, { claimed_by: interaction.user.id });
  const updated = db.getTicket(ticket.id);
  await updateTicketMessage(interaction, updated, { description: `Claimed by ${interaction.user}.` });
  return interaction.reply({ embeds: [ui.ok(`You claimed this ticket.`, '🙋 Claimed')], ephemeral: true });
}

function isStaffMember(member) {
  if (!member) return false;
  if (member.id === member.guild.ownerId) return true;
  if (member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return true;
  return member.roles.cache.some((r) => STAFF_ROLE_NAMES.includes(r.name.toLowerCase())) ||
    member.permissions.has(PermissionsBitField.Flags.ModerateMembers);
}

/** Edit the first bot message in the ticket channel (the ticket card). */
async function updateTicketMessage(interaction, ticket, extra = {}) {
  try {
    const channel = interaction.channel;
    const message = ticket.message_id
      ? await channel.messages.fetch(ticket.message_id).catch(() => null)
      : null;
    if (!message) return;
    // Keep the answers from the first embed.
    const old = message.embeds[0];
    const answersField = old?.fields?.find((f) => f.name === '📝 Answers');
    const embed = ticketEmbed(ticket, {
      title: old?.title || undefined,
      description: extra.description,
      answers: answersField?.value ? [answersField.value] : [],
    });
    await message.edit({ embeds: [embed], components: ticketComponents(ticket) });
  } catch (err) {
    logError('ticket update', err);
  }
}

async function handlePriority(interaction, ticket, priority) {
  if (!isStaffMember(interaction.member)) {
    return interaction.reply({ embeds: [ui.error('Only staff can change the priority.')], ephemeral: true });
  }
  if (!PRIORITIES.some((p) => p.key === priority)) {
    return interaction.reply({ embeds: [ui.error('Unknown priority.')], ephemeral: true });
  }
  db.updateTicket(ticket.id, { priority });
  const updated = db.getTicket(ticket.id);
  await updateTicketMessage(interaction, updated, { description: `Priority set to **${priority}** by ${interaction.user}.` });
  return interaction.reply({ embeds: [ui.ok(`Priority is now **${priority}**.`, '🚦 Priority')], ephemeral: true });
}

async function handleNoteModal(interaction, ticket) {
  if (!isStaffMember(interaction.member)) {
    return interaction.reply({ embeds: [ui.error('Only staff can add a ticket note.')], ephemeral: true });
  }
  const text = interaction.fields.getTextInputValue('note').trim();
  if (!text) {
    return interaction.reply({ embeds: [ui.error('Write something in the note.')], ephemeral: true });
  }
  db.addTicketNote(ticket.id, interaction.user.id, text);
  const channel = interaction.channel;
  await channel.send({
    embeds: [ui.embed({
      title: '🗒️ Staff note',
      description: cut(text, 3800),
      fields: [{ name: '👤 Added by', value: `${interaction.user}`, inline: true }],
      color: T.info,
      timestamp: true,
    })],
  });
  await updateTicketMessage(interaction, db.getTicket(ticket.id));
  return interaction.reply({ embeds: [ui.ok('Note saved in the ticket and in the transcript.', '🗒️ Note added')], ephemeral: true });
}

async function askClose(interaction, ticket) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket:close-yes:${ticket.id}`)
      .setLabel('Yes, close it')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`ticket:close-no:${ticket.id}`)
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Secondary),
  );
  return interaction.reply({
    embeds: [ui.warn('Do you want to close this ticket? I will save a transcript and then delete the channel.', '🔒 Close ticket?')],
    components: [row],
    ephemeral: true,
  });
}

async function closeTicket(interaction, ticket) {
  const openedBy = ticket.user_id;
  if (interaction.user.id !== openedBy && !isStaffMember(interaction.member)) {
    return interaction.reply({ embeds: [ui.error('Only the ticket opener or staff can close this ticket.')], ephemeral: true });
  }

  await interaction.update({
    embeds: [ui.ok('Closing the ticket and saving the transcript…', '🔒 Closing')],
    components: [],
  });

  const channel = interaction.channel;
  let transcript = null;
  try {
    transcript = await createTranscript(channel, ticket);
  } catch (err) {
    logError('transcript', err);
  }

  db.updateTicket(ticket.id, { status: 'closed', closed_at: Date.now() });

  const settings = db.getSettings(interaction.guild.id);
  const logChannel = settings.ticket_log
    ? interaction.guild.channels.cache.get(settings.ticket_log)
    : null;

  const link = transcript && config.publicUrl ? `${config.publicUrl}/transcript/${transcript.fileName}` : null;
  const logEmbed = ui.embed({
    title: '🎫 Ticket closed',
    fields: [
      { name: '🆔 Ticket', value: `\`${ticket.id}\``, inline: true },
      { name: '👤 Opened by', value: `<@${openedBy}>`, inline: true },
      { name: '🔒 Closed by', value: `${interaction.user}`, inline: true },
      { name: '🎟️ Type', value: getType(ticket.type)?.label || ticket.type, inline: true },
      { name: '🚦 Priority', value: ticket.priority, inline: true },
      { name: '🗒️ Notes', value: String(db.getTicketNotes(ticket.id).length), inline: true },
      { name: '🧾 Transcript', value: link ? `[Open transcript](${link})` : (transcript ? 'Attached below.' : 'Transcript failed.'), inline: false },
    ],
    color: T.info,
    timestamp: true,
  });

  const files = transcript
    ? [new AttachmentBuilder(transcript.filePath, { name: transcript.fileName })]
    : [];

  if (logChannel) {
    await logChannel.send({ embeds: [logEmbed], files }).catch((err) => logError('ticket log', err));
  } else if (transcript) {
    await interaction.user.send({ embeds: [logEmbed], files }).catch(() => null);
  }

  await channel.send({
    embeds: [ui.embed({
      title: '🔒 Ticket closed',
      description: 'This channel will be deleted in 5 seconds. Thank you!',
      color: T.danger,
    })],
  });

  setTimeout(() => {
    channel.delete(`Ticket ${ticket.id} closed`).catch(() => null);
  }, 5000);
}

module.exports = {
  buildPanel,
  buildModal,
  buildTicketModal: buildModal,
  createTicketChannel,
  ticketEmbed,
  ticketComponents,
  handleClaim,
  handlePriority,
  handleNoteModal,
  askClose,
  closeTicket,
  isStaffMember,
  PRIORITIES,
  priorityInfo,
};
