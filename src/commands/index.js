'use strict';

/**
 * The command registry.
 * Every file below exports an array of commands. One list drives both
 * the slash commands and the text commands.
 */

const { buildSlash } = require('./schema');

const groups = [
  require('./utility'),
  require('./setup'),
  require('./moderation'),
  require('./roles'),
  require('./tickets'),
  require('./poll'),
  require('./music'),
];

const commands = groups.flat();
const byName = new Map();

for (const command of commands) {
  if (byName.has(command.name)) {
    throw new Error(`Two commands use the name "${command.name}".`);
  }
  byName.set(command.name, command);
}

const aliases = new Map();
for (const command of commands) {
  for (const alias of command.aliases || []) {
    if (byName.has(alias) || aliases.has(alias)) {
      throw new Error(`The alias "${alias}" is used twice.`);
    }
    aliases.set(alias, command);
  }
}

/** Every command, in menu order. */
function all() {
  return commands;
}

/** Look up by name or alias. */
function find(name) {
  if (!name) return null;
  const key = String(name).toLowerCase();
  return byName.get(key) || aliases.get(key) || null;
}

/** Slash command JSON for client.application.commands.set(). */
function slashData() {
  return commands.map((command) => buildSlash(command).toJSON());
}

/** Text-only commands (used by help and the parser). */
function aliasesOf(command) {
  return command.aliases || [];
}

module.exports = { all, find, slashData, aliasesOf, commands };
