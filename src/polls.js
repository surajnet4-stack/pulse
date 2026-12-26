'use strict';

/**
 * Polls: one embed, one row of buttons, live counts and a timed close.
 * Votes are stored in SQLite so a restart does not lose them.
 */

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const config = require('./config');
const db = require('./db');
const ui = require('./ui');
const { cut, logError } = require('./utils');

const T = config.theme;
const NUMBERS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];

function parseVotes(raw) {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
}

function counts(poll) {
  const options = JSON.parse(poll.options);
  const votes = parseVotes(poll.votes);
  const tally = options.map(() => 0);
  for (const choice of Object.values(votes)) {
    if (Number.isInteger(choice) && tally[choice] !== undefined) tally[choice] += 1;
  }
  return { options, tally, total: Object.keys(votes).length };
}

function bar(count, total, size = 10) {
  if (!total) return '▱'.repeat(size);
  const filled = Math.round((count / total) * size);
  return '▰'.repeat(filled) + '▱'.repeat(Math.max(0, size - filled));
}

function buildPollEmbed(poll, { final = false } = {}) {
  const { options, tally, total } = counts(poll);
  const fields = options.map((option, index) => ({
    name: `${NUMBERS[index] || '•'} ${cut(option, 90)}`,
    value: `${bar(tally[index], total)} **${tally[index]}** vote${tally[index] === 1 ? '' : 's'}`,
    inline: false,
  }));
  const ends = Math.floor(poll.ends_at / 1000);
  return ui.embed({
    title: final ? '📊 Poll result' : '📊 Poll',
    description: [
      `**${cut(poll.question, 250)}**`,
      '',
      final ? 'This poll is closed. Here is the final count.' : `Voting ends <t:${ends}:R> · <t:${ends}:t>`,
      `**${total}** vote${total === 1 ? '' : 's'} so far.`,
    ].join('\n'),
    fields,
    color: final ? T.dark : T.accent,
    timestamp: true,
  });
}

function buildPollRows(poll) {
  const { options } = counts(poll);
  const rows = [];
  for (let i = 0; i < options.length; i += 5) {
    const row = new ActionRowBuilder();
    options.slice(i, i + 5).forEach((option, offset) => {
      const index = i + offset;
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`poll:vote:${poll.id}:${index}`)
          .setLabel(`${NUMBERS[index] || '•'} ${cut(option, 60)}`)
          .setStyle(ButtonStyle.Secondary),
      );
    });
    rows.push(row);
  }
  return rows;
}

/** Close a poll: final embed, no buttons, and a result message. */
async function finishPoll(client, poll) {
  if (poll.closed) return;
  db.closePoll(poll.id);
  const fresh = db.getPoll(poll.id);
  try {
    const channel = await client.channels.fetch(poll.channel_id).catch(() => null);
    if (!channel) return;
    if (fresh.message_id) {
      const message = await channel.messages.fetch(fresh.message_id).catch(() => null);
      if (message) await message.edit({ embeds: [buildPollEmbed(fresh, { final: true })], components: [] });
    }
    const { options, tally, total } = counts(fresh);
    const best = tally.indexOf(Math.max(...tally));
    const winner = total === 0 ? 'No votes.' : `**${cut(options[best], 100)}** wins with **${tally[best]}** vote${tally[best] === 1 ? '' : 's'}.`;
    await channel.send({
      embeds: [ui.embed({
        title: '🏁 Poll finished',
        description: [`**${cut(fresh.question, 250)}**`, '', winner].join('\n'),
        fields: [{ name: '🗳️ Total votes', value: String(total), inline: true }],
        color: T.accent,
      })],
    });
  } catch (err) {
    logError('poll close', err);
  }
}

/** Handle a vote button. */
async function handleVote(interaction, pollId, index) {
  const poll = db.getPoll(pollId);
  if (!poll) return interaction.reply({ embeds: [ui.error('This poll is gone.')], ephemeral: true });
  if (poll.closed || Date.now() > poll.ends_at) {
    return interaction.reply({ embeds: [ui.info('This poll has ended.')], ephemeral: true });
  }
  const options = JSON.parse(poll.options);
  if (!options[index]) return interaction.reply({ embeds: [ui.error('Unknown option.')], ephemeral: true });

  const votes = parseVotes(poll.votes);
  const previous = votes[interaction.user.id];
  if (previous === index) {
    delete votes[interaction.user.id];
    db.setPollVotes(poll.id, votes);
    await interaction.update({ embeds: [buildPollEmbed(db.getPoll(poll.id))], components: buildPollRows(db.getPoll(poll.id)) });
    return interaction.followUp({ embeds: [ui.info(`Your vote for **${cut(options[index], 80)}** is removed.`)], ephemeral: true });
  }
  votes[interaction.user.id] = index;
  db.setPollVotes(poll.id, votes);
  const fresh = db.getPoll(poll.id);
  await interaction.update({ embeds: [buildPollEmbed(fresh)], components: buildPollRows(fresh) });
  return interaction.followUp({ embeds: [ui.ok(`Your vote is on **${cut(options[index], 80)}**. Tap again to remove it.`)], ephemeral: true });
}

/** Check open polls every 15 seconds and close the ones that ended. */
async function checkEndedPolls(client) {
  const open = db.getOpenPolls();
  for (const poll of open) {
    if (Date.now() >= poll.ends_at) await finishPoll(client, poll);
  }
}

module.exports = {
  buildPollEmbed,
  buildPollRows,
  handleVote,
  finishPoll,
  checkEndedPolls,
  NUMBERS,
};
