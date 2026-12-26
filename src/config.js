'use strict';

/**
 * Pulse configuration.
 * Every value comes from environment variables so no secret is ever in the repo.
 */

// Load .env in local runs. On a host (Kravn, Sillydev) the panel sets the vars.
require('dotenv').config();

/** 4VILL LABS - the main server. */
const MAIN_GUILD_ID = '1586299919767961665';

const config = {
  token: (process.env.DISCORD_TOKEN || '').trim(),
  ownerId: (process.env.OWNER_ID || '').trim(),
  mainGuildId: MAIN_GUILD_ID,

  // The public repo, used to read status.json without a private API.
  repo: 'surajnet4-stack/pulse',
  statusUrl: 'https://raw.githubusercontent.com/surajnet4-stack/pulse/main/status.json',

  ai: {
    baseUrl: (process.env.AI_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, ''),
    apiKey: (process.env.AI_API_KEY || '').trim(),
    model: (process.env.AI_MODEL || 'nvidia/nemotron-3.5-lightning:free').trim(),
  },

  lavalink: {
    url: (process.env.LAVALINK_URL || '').trim(),
    key: (process.env.LAVALINK_KEY || '').trim(),
  },

  port: Number(process.env.PORT || 3000),
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),

  // Default prefix until the owner changes it with /prefix.
  defaultPrefix: ';',

  theme: {
    accent: 0x2ee6c5, // teal accent
    dark: 0x0e2f33, // dark teal
    deep: 0x08201f,
    danger: 0xff4d5e,
    warning: 0xffb020,
    info: 0x3ba7b5,
  },

  footer: 'Pulse \u00b7 Made by Frz',
};

/** Music is only on when both Lavalink values are present. */
config.musicEnabled = Boolean(config.lavalink.url && config.lavalink.key);

module.exports = config;
