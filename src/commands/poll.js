'use strict';

/**
 * /poll <question> | <option> | <option> [minutes]
 * One minute minimum, 7 days maximum. Live counts with buttons.
 */

const db = require('../db');
const ui = require('../ui');
const { buildPollEmbed, buildPollRows } = require('../polls');
const { UsageError } = require('../utils');

/** Split "Question | a | b | c" or "Question, a, b, c" into parts. */
function splitPoll(input) {
  const text = String(input || '').trim();
  if (text.includes('|')) return text.split('|').map((part) => part.trim()).filter(Boolean);
  if (text.includes(',')) {
    const parts = text.split(',').map((part) => part.trim()).filter(Boolean);
    // First part is the question, the rest are options.
    if (parts.length >= 3) return parts;
  }
  return [text];
}

const pollCommand = {
  name: 'poll',
  description: 'Start a poll with a timed end.',
  usage: 'poll <question> | <option> | <option> [minutes]',
  category: 'Utility',
  args: [
    { name: 'question', type: 'string', description: 'The poll question', required: true },
    { name: 'options', type: 'string', description: 'Options, separate with | or ,', required: true },
    { name: 'minutes', type: 'integer', description: 'Minutes until the poll ends (default 5)', required: false, min: 1, max: 10080 },
  ],
  async parseText(ctx) {
    const parts = splitPoll(ctx.rest);
    // A trailing number like "10m" or "10 minutes" sets the time.
    let minutes = 5;
    const last = parts[parts.length - 1];
    const timeMatch = last && last.match(/^(\d+)\s*(m|min|mins|minutes)?$/i);
    if (timeMatch && parts.length > 3) {
      minutes = Number(timeMatch[1]);
      parts.pop();
    }
    const [question, ...options] = parts;
    if (!question) throw new UsageError('Write a question first.');
    if (options.length < 2) {
      throw new UsageError('Give at least 2 options.\n**Example:** `poll Best time? | Morning | Evening | Night | 10`');
    }
    return { question, options: options.join(' | '), minutes };
  },
  async run(ctx) {
    let question = String(ctx.params.question || '').trim();
    let options = String(ctx.params.options || '')
      .split(/[|,]/)
      .map((part) => part.trim())
      .filter(Boolean);
    const minutes = Number(ctx.params.minutes || 5);

    if (!ctx.interaction) {
      // Text parsing already split the question and options.
      if (ctx.params.options && !String(ctx.params.options).includes('|')) {
        options = String(ctx.params.options).split(',').map((p) => p.trim()).filter(Boolean);
      }
    }

    if (!question) throw new UsageError('Write a question first.');
    if (options.length < 2) throw new UsageError('Give at least 2 options.');
    if (options.length > 10) throw new UsageError('Use 10 options at most.');
    if (!Number.isFinite(minutes) || minutes < 1) throw new UsageError('The time must be at least 1 minute.');

    const endsAt = Date.now() + minutes * 60000;
    const poll = db.createPoll(ctx.guild.id, ctx.channel.id, question, options, endsAt);

    const message = await ctx.reply({
      embeds: [buildPollEmbed(poll)],
      components: buildPollRows(poll),
    });
    db.setPollMessage(poll.id, message.id);

    if (ctx.interaction) {
      await ctx.interaction.followUp({
        embeds: [ui.ok(`Poll is live in ${ctx.channel}. It ends <t:${Math.floor(endsAt / 1000)}:R>.`, '📊 Poll started')],
        ephemeral: true,
      });
    }
    return message;
  },
};

module.exports = [pollCommand];
