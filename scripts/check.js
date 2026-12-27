'use strict';

/**
 * A small, fast check for Pulse. No Discord connection and no token needed.
 * Run: npm run check
 */

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');

// The config module needs a value, but never a real one for this check.
process.env.DISCORD_TOKEN = process.env.DISCORD_TOKEN || 'check-only';

const root = path.join(__dirname, '..');
let checks = 0;

function pass(name) {
  checks += 1;
  console.log(`  ok  ${name}`);
}

function section(name) {
  console.log(`\n${name}`);
}

section('Commands');
const registry = require('../src/commands');
const commands = registry.all();
assert.ok(commands.length >= 25, `expected at least 25 commands, got ${commands.length}`);
pass(`${commands.length} commands loaded`);

const names = new Set();
for (const command of commands) {
  assert.ok(/^[a-z0-9-]{1,32}$/.test(command.name), `bad command name: ${command.name}`);
  assert.ok(command.description && command.description.length <= 100, `bad description: ${command.name}`);
  assert.ok(typeof command.run === 'function', `command has no run(): ${command.name}`);
  assert.ok(!names.has(command.name), `duplicate command: ${command.name}`);
  names.add(command.name);
  for (const arg of command.args || []) {
    assert.ok(/^[a-z0-9_-]{1,32}$/.test(arg.name), `bad arg name ${arg.name} in ${command.name}`);
    assert.ok(arg.description && arg.description.length <= 100, `bad arg description in ${command.name}`);
  }
}
pass('names, descriptions and arguments are valid');

const slash = registry.slashData();
assert.ok(slash.length === commands.length);
for (const data of slash) {
  assert.ok(data.name && data.description, 'slash data is incomplete');
  JSON.stringify(data); // must be serialisable
}
pass('slash command JSON is valid');

section('Required commands');
for (const name of [
  'setup', 'prefix', 'about', 'projects', 'status', 'faq', 'ask', 'poll',
  'ban', 'kick', 'timeout', 'warn', 'warns', 'unwarn', 'clear', 'slowmode',
  'lock', 'unlock', 'unban', 'softban', 'note', 'role', 'admin', 'mod', 'guest',
  'ticket', 'play', 'skip', 'stop', 'queue', 'help', 'ping', 'say',
]) {
  assert.ok(registry.find(name), `missing command: ${name}`);
}
pass('every must-have command is registered');

section('Data files');
const status = JSON.parse(fs.readFileSync(path.join(root, 'status.json'), 'utf8'));
assert.ok(Array.isArray(status.projects) && status.projects.length > 0, 'status.json needs projects');
assert.ok(Array.isArray(status.sites), 'status.json needs sites');
const { countProjects } = require('../src/status');
const counts = countProjects(status.projects);
assert.ok(counts.total === status.projects.length);
pass(`status.json: ${counts.total} projects, ${status.sites.length} sites`);

const faq = JSON.parse(fs.readFileSync(path.join(root, 'faq.json'), 'utf8'));
assert.ok(faq.about && faq.sells?.length && faq.prices?.one_page_site, 'faq.json is incomplete');
assert.ok(faq.questions?.length >= 5, 'faq.json needs questions');
pass(`faq.json: ${faq.questions.length} questions`);

section('Modules');
for (const name of [
  'db', 'ui', 'utils', 'ai', 'status', 'music', 'polls', 'tickets',
  'ticket-types', 'transcript', 'automod', 'events', 'handlers', 'commands/schema',
]) {
  require(`../src/${name}`);
}
pass('every module loads');

section('Assets');
for (const file of ['logo.png', 'banner.png']) {
  const full = path.join(root, 'assets', file);
  assert.ok(fs.existsSync(full), `missing asset: ${file} (run npm run assets)`);
  const head = fs.readFileSync(full).subarray(0, 8);
  assert.ok(head.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), `${file} is not a PNG`);
}
pass('logo.png and banner.png are valid PNG files');

section('Text command parsing');
const { textParams } = require('../src/commands/schema');
const { parseDuration, formatDuration, tokenize } = require('../src/utils');

const { Collection } = require('discord.js');
const target = {
  id: '123456789012345678',
  user: { username: 'tester', tag: 'tester#0001', bot: false },
  roles: { cache: new Collection() },
  manageable: true,
};
const roleCache = new Collection([['999', { id: '999', name: 'Moderator' }]]);
const fakeCtx = {
  guild: {
    id: '1',
    ownerId: '2',
    members: {
      cache: new Collection([[target.id, target]]),
      fetch: async () => target,
      search: async () => null,
    },
    roles: { cache: roleCache },
    channels: { cache: new Collection() },
  },
  rest: `<@${target.id}> spam`,
  usage: 'ban @user spam',
};

(async () => {
  const ban = registry.find('ban');
  const banned = await textParams(fakeCtx, ban);
  assert.strictEqual(banned.user.id, target.id);
  assert.strictEqual(banned.reason, 'spam');
  pass('ban @user reason → parsed');

  const role = registry.find('role');
  const roleParsed = await textParams(
    { ...fakeCtx, rest: 'add Moderator @123456789012345678', usage: 'role add <name> @user' },
    role,
  );
  assert.strictEqual(roleParsed.action, 'add');
  assert.strictEqual(roleParsed.name, 'Moderator');
  assert.strictEqual(roleParsed.user.id, target.id);
  pass('role add Moderator @user → parsed');

  const poll = registry.find('poll');
  const pollParsed = await textParams(
    { ...fakeCtx, rest: 'Best time? | Morning | Evening | Night | 10', usage: 'poll' },
    poll,
  );
  assert.strictEqual(pollParsed.question, 'Best time?');
  assert.strictEqual(pollParsed.minutes, 10);
  assert.ok(String(pollParsed.options).includes('Morning'));
  pass('poll question | option | option | 10 → parsed');

  assert.strictEqual(parseDuration('10m'), 600000);
  assert.strictEqual(parseDuration('2h'), 7200000);
  assert.strictEqual(parseDuration('nope'), null);
  assert.strictEqual(formatDuration(5400000), '1h 30m');
  assert.deepStrictEqual(tokenize('"two words" three'), ['two words', 'three']);
  pass('duration and token helpers');

  section('Result');
  console.log(`  ${checks} checks passed. Pulse is ready to run.`);
})().catch((err) => {
  console.error('\nCheck failed:', err.message);
  process.exit(1);
});
