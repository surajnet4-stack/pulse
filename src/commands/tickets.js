'use strict';

/**
 * /ticket panel  - post the ticket panel in this channel
 * /ticket close  - close the current ticket (also works with a text command)
 */

const db = require('../db');
const ui = require('../ui');
const { buildPanel } = require('../tickets');
const { isStaffMember } = require('../tickets');
const { UsageError } = require('../utils');

const ticket = {
  name: 'ticket',
  description: 'Post the ticket panel or close the current ticket.',
  usage: 'ticket <panel|close>',
  category: 'Tickets',
  permission: null, // checked inside: panel needs staff, close needs the opener or staff
  textOnly: true,
  slashBuilder: (builder) =>
    builder
      .addSubcommand((sub) => sub.setName('panel').setDescription('Post the ticket panel in this channel'))
      .addSubcommand((sub) => sub.setName('close').setDescription('Close the current ticket')),
  parseSlash(interaction) {
    return { action: interaction.options.getSubcommand(), value: null };
  },
  async parseText(ctx, _params, tokens) {
    const action = (tokens[0] || 'panel').toLowerCase();
    if (!['panel', 'close', 'setup'].includes(action)) {
      throw new UsageError('**Use:** `ticket panel` or `ticket close`');
    }
    return { action };
  },
  async run(ctx) {
    if (ctx.params.action === 'close') {
      const record = db.getTicketByChannel(ctx.channel.id);
      if (!record) throw new UsageError('This channel is not a ticket.');
      if (ctx.user.id !== record.user_id && !isStaffMember(ctx.member)) {
        throw new UsageError('Only the ticket opener or staff can close this ticket.');
      }
      if (ctx.interaction) {
        // Show the confirmation as a normal ephemeral reply.
        const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`ticket:close-yes:${record.id}`).setLabel('Yes, close it').setEmoji('🔒').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId(`ticket:close-no:${record.id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
        );
        return ctx.interaction.reply({
          embeds: [ui.warn('Do you want to close this ticket? I will save a transcript and delete the channel.', '🔒 Close ticket?')],
          components: [row],
          ephemeral: true,
        });
      }
      return ctx.reply({
        embeds: [ui.warn('Open the Close button on the ticket card to close it. A transcript is saved first.', '🔒 Close ticket')],
      });
    }

    if (!isStaffMember(ctx.member)) throw new UsageError('Only staff can post the ticket panel.');
    const settings = db.getSettings(ctx.guild.id);
    if (!settings.ticket_category) throw new UsageError('Run `/setup` first, so the ticket category exists.');

    const panel = buildPanel();
    const message = await ctx.reply(panel);
    // For a slash command the reply is fetched once more to get the message id.
    const posted = ctx.interaction ? await ctx.interaction.fetchReply().catch(() => null) : message;
    db.setSettings(ctx.guild.id, {
      panel_channel: ctx.channel.id,
      panel_message: posted?.id || null,
    });
    return posted || message;
  },
};

module.exports = [ticket];
