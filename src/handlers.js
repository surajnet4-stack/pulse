'use strict';

/**
 * The router.
 * One place for slash commands, text commands, buttons, select menus and modals.
 * Every failure becomes a friendly embed - never a crash.
 */

const {
  ActionRowBuilder,
  Events,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const config = require('./config');
const db = require('./db');
const ui = require('./ui');
const registry = require('./commands');
const { slashParams, textParams } = require('./commands/schema');
const { hasPermission, UsageError, logError, isStaff } = require('./utils');
const automod = require('./automod');
const tickets = require('./tickets');
const polls = require('./polls');
const events = require('./events');
const { getFaq, ask } = require('./ai');

const T = config.theme;

/* -------------------------------------------------------------------- context */

function makeCtx({ client, guild, member, user, channel, interaction, message, rest, usage }) {
  return {
    client,
    registry,
    guild,
    member,
    user,
    channel,
    interaction,
    message,
    rest: rest || '',
    usage: usage || '',
    params: {},
    /** Reply to this command on any source. */
    async reply(payload) {
      if (interaction) {
        if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
        return interaction.reply(payload);
      }
      return channel.send(payload);
    },
    /** Slash interactions need a defer for work that takes more than 3 seconds. */
    async defer(ephemeral = false) {
      if (interaction && !interaction.deferred && !interaction.replied) {
        await interaction.deferReply({ ephemeral });
      }
    },
  };
}

/** Friendly error for any source. */
async function replyError(target, err, source) {
  const friendly = err instanceof UsageError;
  if (!friendly) logError(source, err);
  const text = friendly
    ? err.message
    : 'Pulse hit a snag. Try again in a moment. Still stuck? Email Frz: suraj.net4@gmail.com';
  const payload = { embeds: [ui.error(text)], ephemeral: true };

  try {
    if (target.isRepliable?.()) {
      if (target.deferred || target.replied) return target.followUp(payload);
      return target.reply(payload);
    }
    const sent = await target.channel?.send({ embeds: [ui.error(text)] });
    if (sent) setTimeout(() => sent.delete().catch(() => null), 10000);
    return sent;
  } catch {
    return null;
  }
}

/* --------------------------------------------------------------------- slash */

async function handleSlash(interaction, client) {
  const command = registry.find(interaction.commandName);
  if (!command) {
    const guess = registry.suggest(interaction.commandName);
    const hint = guess
      ? `Did you mean \`/${guess.name}\`? Try \`/help\`.`
      : 'Try `/help`.';
    return interaction.reply({ embeds: [ui.error(`I do not know that command. ${hint}`, '🤔 Unknown command')], ephemeral: true });
  }
  if (!interaction.guild) {
    return interaction.reply({ embeds: [ui.error('Pulse only works inside a server.')], ephemeral: true });
  }

  const member = interaction.member;
  if (command.permission && !hasPermission(member, command.permission)) {
    const who = command.permission === 'owner' ? 'the server owner' : command.permission === 'admin' ? 'an admin' : 'staff';
    return interaction.reply({ embeds: [ui.error(`Only ${who} can use \`/${command.name}\`.`)], ephemeral: true });
  }

  const ctx = makeCtx({
    client,
    guild: interaction.guild,
    member,
    user: interaction.user,
    channel: interaction.channel,
    interaction,
    usage: `/${command.name}`,
  });

  try {
    ctx.params = slashParams(interaction, command);
    await command.run(ctx);
  } catch (err) {
    await replyError(interaction, err, `/${command.name}`);
  }
}

/* --------------------------------------------------------------------- text */

/** Work out if a message is a command. Handles prefix, no prefix and @mention. */
function resolveTextCommand(content, guildId, client) {
  const settings = db.getSettings(guildId);
  const prefix = settings.prefix === null ? config.defaultPrefix : settings.prefix;
  const text = content.trim();

  let body = null;
  const mentionPattern = new RegExp(`^<@!?${client.user.id}>\\s*`);
  if (mentionPattern.test(text)) {
    body = text.replace(mentionPattern, '').trim();
  } else if (prefix === '') {
    const firstWord = text.split(/\s+/)[0].toLowerCase();
    if (registry.find(firstWord)) body = text;
  } else if (text.startsWith(prefix)) {
    body = text.slice(prefix.length).trim();
  }
  if (!body) return null;

  const words = body.split(/\s+/);
  const word = words.shift().toLowerCase();
  const command = registry.find(word);
  if (!command) return null;

  return { command, rest: body.slice(word.length).trim(), prefix };
}

async function handleMessage(message, client) {
  if (!message.guild || message.author.bot) return;
  if (message.system) return;

  // Automod first, so spam never reaches a command.
  const removed = await automod.run(message).catch((err) => {
    logError('automod', err);
    return false;
  });
  if (removed) return;

  const found = resolveTextCommand(message.content, message.guild.id, client);
  if (!found) return;

  const { command, rest, prefix } = found;
  const shownPrefix = prefix === '' ? '' : prefix;
  const usage = `${shownPrefix}${command.usage || command.name}`;

  if (command.permission && !hasPermission(message.member, command.permission)) {
    const who = command.permission === 'owner' ? 'the server owner' : command.permission === 'admin' ? 'an admin' : 'staff';
    const sent = await message.channel
      .send({ embeds: [ui.error(`Only ${who} can use \`${command.name}\`.`, '🔒 No access')] })
      .catch(() => null);
    if (sent) setTimeout(() => sent.delete().catch(() => null), 8000);
    return;
  }

  const ctx = makeCtx({
    client,
    guild: message.guild,
    member: message.member,
    user: message.author,
    channel: message.channel,
    message,
    rest,
    usage,
  });

  try {
    ctx.params = await textParams(ctx, command);
    await command.run(ctx);
  } catch (err) {
    await replyError(message, err, command.name);
  }
}

/* --------------------------------------------------------------- components */

async function answerFaq(interaction, index) {
  const faq = getFaq();
  const question = faq.questions?.[Number(index)];
  if (!question) {
    return interaction.reply({ embeds: [ui.error('I cannot find that question. Run `/faq` again.')], ephemeral: true });
  }
  return interaction.reply({
    embeds: [ui.embed({
      title: `❓ ${question.question}`,
      description: question.answer,
      fields: [{ name: '📬 More help', value: 'Email **suraj.net4@gmail.com** · Discord **.4vil_** · or open a ticket.', inline: false }],
      color: T.accent,
    })],
    ephemeral: true,
  });
}

async function askModal(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const question = interaction.fields.getTextInputValue('question').trim();
  if (question.length < 3) {
    return interaction.editReply({ embeds: [ui.error('Write a longer question.')] });
  }
  const result = await ask(question);
  return interaction.editReply({
    embeds: [ui.embed({
      title: '💬 Answer',
      description: result.text,
      fields: [{ name: '❔ Your question', value: question.slice(0, 500) }],
      color: result.offline ? T.warning : T.accent,
    })],
  });
}

async function handleButton(interaction, client) {
  const id = interaction.customId;

  if (id.startsWith('faq:q:')) return answerFaq(interaction, id.split(':')[2]);

  if (id.startsWith('poll:vote:')) {
    const [, , pollId, index] = id.split(':');
    return polls.handleVote(interaction, pollId, Number(index));
  }

  if (id.startsWith('ticket:')) {
    const [, action, ticketId] = id.split(':');
    const ticket = db.getTicket(ticketId);
    if (!ticket) return interaction.reply({ embeds: [ui.error('This ticket is not in the database.')], ephemeral: true });

    if (action === 'claim') return tickets.handleClaim(interaction, ticket);
    if (action === 'close') return tickets.askClose(interaction, ticket);
    if (action === 'close-yes') return tickets.closeTicket(interaction, ticket);
    if (action === 'close-no') {
      return interaction.update({ embeds: [ui.info('Close cancelled. The ticket stays open.', '✅ Cancelled')], components: [] });
    }
    if (action === 'note') {
      const modal = new ModalBuilder()
        .setCustomId(`ticket:note-modal:${ticket.id}`)
        .setTitle('Add a staff note')
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('note')
              .setLabel('Note (only staff can see this)')
              .setStyle(TextInputStyle.Paragraph)
              .setMaxLength(900)
              .setRequired(true),
          ),
        );
      return interaction.showModal(modal);
    }
  }
  return null;
}

async function handleSelect(interaction) {
  const id = interaction.customId;

  if (id === 'ticket:open') {
    const modal = tickets.buildModal(interaction.values[0]);
    if (!modal) return interaction.reply({ embeds: [ui.error('That ticket type is not available.')], ephemeral: true });
    return interaction.showModal(modal);
  }

  if (id.startsWith('ticket:priority:')) {
    const ticketId = id.split(':')[2];
    const ticket = db.getTicket(ticketId);
    if (!ticket) return interaction.reply({ embeds: [ui.error('This ticket is not in the database.')], ephemeral: true });
    return tickets.handlePriority(interaction, ticket, interaction.values[0]);
  }

  if (id === 'faq:menu') return answerFaq(interaction, interaction.values[0]);
  return null;
}

/* -------------------------------------------------------------------- modals */

async function handleModal(interaction) {
  const id = interaction.customId;

  if (id.startsWith('ticket:modal:')) {
    const typeKey = id.split(':')[2];
    return tickets.createTicketChannel(interaction, typeKey);
  }

  if (id.startsWith('ticket:note-modal:')) {
    const ticketId = id.split(':')[2];
    const ticket = db.getTicket(ticketId);
    if (!ticket) return interaction.reply({ embeds: [ui.error('This ticket is not in the database.')], ephemeral: true });
    return tickets.handleNoteModal(interaction, ticket);
  }

  if (id === 'faq:modal') return askModal(interaction);
  return null;
}

/* ------------------------------------------------------------------- router */

async function onInteraction(interaction, client) {
  try {
    if (interaction.isChatInputCommand()) return await handleSlash(interaction, client);
    if (interaction.isButton()) return await handleButton(interaction, client);
    if (interaction.isStringSelectMenu()) return await handleSelect(interaction);
    if (interaction.isModalSubmit()) return await handleModal(interaction);
  } catch (err) {
    if (interaction.isRepliable()) {
      await replyError(interaction, err, 'interaction');
    } else {
      logError('interaction', err);
    }
  }
}

function register(client) {
  client.on(Events.InteractionCreate, (interaction) => {
    onInteraction(interaction, client).catch((err) => logError('interaction router', err));
  });
  client.on(Events.MessageCreate, (message) => {
    handleMessage(message, client).catch((err) => logError('message router', err));
  });
  client.on(Events.GuildMemberAdd, (member) => events.onMemberAdd(member));
  client.on(Events.GuildMemberRemove, (member) => events.onMemberRemove(member));
}

module.exports = {
  register,
  handleMessage,
  handleSlash,
  resolveTextCommand,
  onInteraction,
  makeCtx,
  answerFaq,
  isStaff,
};
