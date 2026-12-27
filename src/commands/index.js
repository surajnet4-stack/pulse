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

/** Edit distance, used to guess the command a typo meant. */
function distance(a, b) {
  const rows = [];
  for (let i = 0; i <= a.length; i += 1) {
    rows[i] = [i];
    for (let j = 1; j <= b.length; j += 1) {
      rows[i][j] = i === 0
        ? j
        : Math.min(
          rows[i - 1][j] + 1,
          rows[i][j - 1] + 1,
          rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
        );
    }
  }
  return rows[a.length][b.length];
}

/** The closest command to a name, or null when nothing is close enough. */
function suggest(name) {
  const key = String(name || '').toLowerCase();
  if (!key) return null;
  let best = null;
  let bestScore = Infinity;
  for (const command of commands) {
    const score = distance(key, command.name);
    if (score < bestScore) {
      bestScore = score;
      best = command;
    }
  }
  return bestScore <= Math.max(2, Math.floor(key.length / 3)) ? best : null;
}

/** Text-only commands (used by help and the parser). */
function aliasesOf(command) {
  return command.aliases || [];
}

module.exports = { all, find, suggest, slashData, aliasesOf, commands };
