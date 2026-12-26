'use strict';

/**
 * One argument schema drives both the slash command and the text command.
 * Example:
 *   args: [{ name: 'user', type: 'user', description: 'Member', required: true }]
 * gives  /ban user:<member>  and  ;ban @member
 */

const {
  SlashCommandBuilder,
  ChannelType,
} = require('discord.js');
const { UsageError, resolveMember, resolveRole, resolveChannel, tokenize } = require('../utils');

/** Add one arg spec to a slash builder as an option. */
function addOption(builder, arg) {
  const desc = (arg.description || arg.name).slice(0, 100);
  const required = Boolean(arg.required);
  switch (arg.type) {
    case 'user':
      return builder.addUserOption((o) => o.setName(arg.name).setDescription(desc).setRequired(required));
    case 'string':
      return builder.addStringOption((o) => {
        o.setName(arg.name).setDescription(desc).setRequired(required);
        if (arg.minLength) o.setMinLength(arg.minLength);
        if (arg.maxLength) o.setMaxLength(arg.maxLength);
        if (arg.choices) o.addChoices(...arg.choices.map((c) => ({ name: c.name || String(c.value), value: c.value })));
        return o;
      });
    case 'integer':
      return builder.addIntegerOption((o) => {
        o.setName(arg.name).setDescription(desc).setRequired(required);
        if (arg.min !== undefined) o.setMinValue(arg.min);
        if (arg.max !== undefined) o.setMaxValue(arg.max);
        if (arg.choices) o.addChoices(...arg.choices.map((c) => ({ name: c.name || String(c.value), value: c.value })));
        return o;
      });
    case 'number':
      return builder.addNumberOption((o) => o.setName(arg.name).setDescription(desc).setRequired(required));
    case 'boolean':
      return builder.addBooleanOption((o) => o.setName(arg.name).setDescription(desc).setRequired(required));
    case 'channel':
      return builder.addChannelOption((o) => {
        o.setName(arg.name).setDescription(desc).setRequired(required);
        o.addChannelTypes(ChannelType.GuildText);
        return o;
      });
    case 'role':
      return builder.addRoleOption((o) => o.setName(arg.name).setDescription(desc).setRequired(required));
    default:
      return builder;
  }
}

/** Build the slash command JSON for a command module. */
function buildSlash(command) {
  if (command.slashBuilder) return command.slashBuilder(new SlashCommandBuilder()).setName(command.name).setDescription(command.description);
  const builder = new SlashCommandBuilder().setName(command.name).setDescription(command.description);
  for (const arg of command.args || []) addOption(builder, arg);
  return builder;
}

/** Read params out of a slash interaction. */
function slashParams(interaction, command) {
  // Commands with subcommands read their own options.
  if (command.parseSlash) return command.parseSlash(interaction) || {};
  const params = {};
  for (const arg of command.args || []) {
    const value = interaction.options.get(arg.name);
    if (arg.type === 'user') {
      params[arg.name] = interaction.options.getMember(arg.name) || value || null;
    } else if (arg.type === 'member') {
      params[arg.name] = interaction.options.getMember(arg.name) || null;
    } else {
      params[arg.name] = value ?? null;
    }
  }
  return params;
}

/** Read params out of a text command line. */
async function textParams(ctx, command) {
  const tokens = tokenize(ctx.rest || '');
  const params = {};
  let index = 0;

  for (const arg of command.args || []) {
    const raw = tokens[index];
    if (raw === undefined) {
      if (arg.required) throw new UsageError(`I need **${arg.name}**.\n**Use:** \`${ctx.usage}\``);
      params[arg.name] = null;
      continue;
    }

    if (arg.type === 'string' && arg.rest) {
      params[arg.name] = tokens.slice(index).join(' ');
      index = tokens.length;
      continue;
    }

    switch (arg.type) {
      case 'user': {
        const member = await resolveMember(ctx.guild, raw);
        if (!member) throw new UsageError(`I cannot find **${raw}**. Mention the member or give their ID.`);
        params[arg.name] = member;
        break;
      }
      case 'role': {
        const role = resolveRole(ctx.guild, raw);
        if (!role) throw new UsageError(`I cannot find the role **${raw}**.`);
        params[arg.name] = role;
        break;
      }
      case 'channel': {
        const channel = resolveChannel(ctx.guild, raw);
        if (!channel) throw new UsageError(`I cannot find the channel **${raw}**.`);
        params[arg.name] = channel;
        break;
      }
      case 'integer':
      case 'number': {
        const value = Number(raw.replace(/[^0-9.-]/g, ''));
        if (!Number.isFinite(value)) throw new UsageError(`**${arg.name}** must be a number.`);
        params[arg.name] = value;
        break;
      }
      case 'boolean':
        params[arg.name] = ['true', 'yes', 'on', '1', 'y'].includes(raw.toLowerCase());
        break;
      default:
        params[arg.name] = raw;
    }
    index += 1;
  }

  if (command.parseText) {
    const extra = await command.parseText(ctx, params, tokens);
    if (extra) Object.assign(params, extra);
  }

  // Text-only commands (for example "role add <name> @user").
  if (command.textOnly) {
    return (await command.parseText(ctx, params, tokens)) || params;
  }
  return params;
}

module.exports = { buildSlash, slashParams, textParams };
