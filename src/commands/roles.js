'use strict';

/**
 * Role commands.
 *   admin @user / mod @user / guest @user  - quick shortcuts by role name
 *   role add <name> @user                  - add any role by name
 *   role remove <name> @user               - remove it again
 * Staff roles can only be given by staff. The hierarchy is checked every time.
 */

const { PermissionsBitField } = require('discord.js');
const config = require('../config');
const ui = require('../ui');
const { checkTarget, logAction, resolveMember, resolveRole, isOwner, UsageError, cut } = require('../utils');

const T = config.theme;

/** Find a role by one of several names. */
function findRole(guild, names) {
  for (const name of names) {
    const role = guild.roles.cache.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (role) return role;
  }
  return null;
}

/** Check that the bot and the member may touch this role. */
function roleGuard(ctx, role) {
  const me = ctx.guild.members.me;
  if (!role) throw new UsageError('I cannot find that role.');
  if (role.id === ctx.guild.roles.everyone.id) throw new UsageError('I cannot give the @everyone role.');
  if (role.managed) throw new UsageError(`**${role.name}** is managed by Discord or a bot. I cannot change it.`);
  if (!me.permissions.has(PermissionsBitField.Flags.ManageRoles)) throw new UsageError('I need the **ManageRoles** permission.');
  if (me.roles.highest.comparePositionTo(role) <= 0) throw new UsageError(`**${role.name}** is above my highest role. Move my role up first.`);
  if (!isOwner(ctx.member) && ctx.member.roles.highest.comparePositionTo(role) <= 0 && !ctx.member.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
    throw new UsageError(`**${role.name}** is above your highest role.`);
  }
}

/** Add or remove a role for a member. */
async function applyRole(ctx, role, add, label) {
  const target = ctx.params.user;
  const problem = checkTarget(ctx.guild, ctx.member, target);
  if (problem) throw new UsageError(problem);
  roleGuard(ctx, role);
  if (!isOwner(ctx.member) && ctx.member.roles.highest.comparePositionTo(role) <= 0) {
    throw new UsageError(`**${role.name}** is above your highest role.`);
  }

  if (add) {
    if (target.roles.cache.has(role.id)) {
      return ctx.reply({ embeds: [ui.info(`**${target.user.tag}** already has **${role.name}**.`, 'ℹ️ No change')] });
    }
    await target.roles.add(role, `${label} by ${ctx.user.tag}`);
  } else {
    if (!target.roles.cache.has(role.id)) {
      return ctx.reply({ embeds: [ui.info(`**${target.user.tag}** does not have **${role.name}**.`, 'ℹ️ No change')] });
    }
    await target.roles.remove(role, `${label} by ${ctx.user.tag}`);
  }

  await logAction(ctx.guild, {
    action: add ? 'Role added' : 'Role removed',
    emoji: add ? '➕' : '➖',
    moderator: ctx.user,
    target: target.user,
    reason: `Role **${role.name}**`,
    color: add ? T.accent : T.warning,
  });

  return ctx.reply({
    embeds: [ui.embed({
      title: add ? '➕ Role added' : '➖ Role removed',
      description: `**${role.name}** ${add ? 'added to' : 'removed from'} **${target.user.tag}**.`,
      color: add ? T.accent : T.warning,
      timestamp: true,
    })],
  });
}

/** Build one shortcut command, for example "admin @user". */
function shortcut({ name, roleNames, description, extra }) {
  return {
    name,
    description,
    usage: `${name} @user`,
    category: 'Roles',
    permission: 'staff',
    args: [{ name: 'user', type: 'user', description: 'Member', required: true }],
    async run(ctx) {
      let role = findRole(ctx.guild, roleNames);
      if (!role && extra?.create) {
        if (!ctx.guild.members.me.permissions.has(PermissionsBitField.Flags.ManageRoles)) {
          throw new UsageError('I need the **ManageRoles** permission.');
        }
        role = await ctx.guild.roles.create({ name: roleNames[0], color: extra.color || 0x6b8f91, reason: 'Pulse: guest role' });
      }
      if (!role) throw new UsageError(`Create a role named **${roleNames[0]}** first, then try again.`);
      return applyRole(ctx, role, true, `Pulse ${name}`);
    },
  };
}

const adminShortcut = shortcut({ name: 'admin', roleNames: ['Admin'], description: 'Give a member the Admin role.' });
const modShortcut = shortcut({ name: 'mod', roleNames: ['Moderator', 'Mod'], description: 'Give a member the Moderator role.' });
const guestShortcut = shortcut({
  name: 'guest',
  roleNames: ['Guest'],
  description: 'Give a member the Guest role.',
  extra: { create: true, color: 0x6b8f91 },
});

const role = {
  name: 'role',
  description: 'Add or remove a role by name.',
  usage: 'role <add|remove> <role name> @user',
  category: 'Roles',
  permission: 'staff',
  textOnly: true,
  slashBuilder: (builder) =>
    builder
      .addSubcommand((sub) =>
        sub.setName('add').setDescription('Add a role to a member')
          .addStringOption((o) => o.setName('name').setDescription('Role name').setRequired(true))
          .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub.setName('remove').setDescription('Remove a role from a member')
          .addStringOption((o) => o.setName('name').setDescription('Role name').setRequired(true))
          .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true)),
      ),
  parseSlash(interaction) {
    return {
      action: interaction.options.getSubcommand(),
      name: interaction.options.getString('name'),
      user: interaction.options.getMember('user'),
    };
  },
  async parseText(ctx, _params, tokens) {
    const action = (tokens[0] || '').toLowerCase();
    if (!['add', 'remove', 'give', 'take'].includes(action)) {
      throw new UsageError(`**Use:** \`${ctx.usage}\`\nExample: \`role add Moderator @user\``);
    }
    if (tokens.length < 3) throw new UsageError(`**Use:** \`${ctx.usage}\``);
    const target = await resolveMember(ctx.guild, tokens[tokens.length - 1]);
    if (!target) throw new UsageError(`I cannot find **${tokens[tokens.length - 1]}**.`);
    const roleName = tokens.slice(1, -1).join(' ');
    const found = resolveRole(ctx.guild, roleName);
    if (!found) throw new UsageError(`I cannot find the role **${roleName}**. Check the exact name.`);
    return { action: ['add', 'give'].includes(action) ? 'add' : 'remove', name: found.name, user: target };
  },
  async run(ctx) {
    const found = resolveRole(ctx.guild, ctx.params.name);
    if (!found) throw new UsageError(`I cannot find the role **${cut(ctx.params.name, 60)}**.`);
    return applyRole(ctx, found, ctx.params.action === 'add', 'Pulse role');
  },
};

module.exports = [adminShortcut, modShortcut, guestShortcut, role];
