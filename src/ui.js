'use strict';

/**
 * Shared look and feel.
 * One theme, one footer, one place for embeds, so every Pulse reply matches.
 */

const path = require('node:path');
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');
const config = require('./config');

const ASSET_DIR = path.join(__dirname, '..', 'assets');
const T = config.theme;

/** Build an embed with the Pulse theme. */
function embed({ title, description, fields = [], color = T.accent, url, thumbnail, image, author, timestamp = false } = {}) {
  const e = new EmbedBuilder().setColor(color).setFooter({ text: config.footer });
  if (title) e.setTitle(String(title).slice(0, 256));
  if (description) e.setDescription(String(description).slice(0, 4096));
  if (fields.length) e.addFields(fields.filter(Boolean).slice(0, 25));
  if (url) e.setURL(url);
  if (thumbnail) e.setThumbnail(thumbnail);
  if (image) e.setImage(image);
  if (author) e.setAuthor(author);
  if (timestamp) e.setTimestamp(new Date());
  return e;
}

const ok = (description, title = '\u2705 Done') => embed({ title, description, color: T.accent });
const info = (description, title = '\ud83d\udca1 Pulse') => embed({ title, description, color: T.info });
const warn = (description, title = '\u26a0\ufe0f Heads up') => embed({ title, description, color: T.warning });
const error = (description, title = '\u26a0\ufe0f Something went wrong') =>
  embed({ title, description, color: T.danger });

/** Yes / no or other short answers. */
const success = ok;

/** File from the assets folder, to attach and use as embed image. */
function asset(name) {
  return new AttachmentBuilder(path.join(ASSET_DIR, name), { name });
}

/** URI used inside an embed that shows an attached file. */
function attached(name) {
  return `attachment://${name}`;
}

module.exports = { embed, ok, info, warn, error, success, asset, attached, theme: T };
