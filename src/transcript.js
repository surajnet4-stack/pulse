'use strict';

/**
 * Ticket transcripts.
 * Fetches the ticket messages and writes one clean HTML file to data/transcripts/.
 * The file can be attached to the log message and served at /transcript/<file>.
 */

const fs = require('node:fs');
const path = require('node:path');
const { transcriptsDir } = require('./db');

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMessage(message) {
  const author = message.author;
  const avatar = author.displayAvatarURL({ extension: 'png', size: 64 });
  const time = new Date(message.createdTimestamp).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' });
  const attachments = [...message.attachments.values()]
    .map((file) => {
      const isImage = /\.(png|jpe?g|gif|webp)$/i.test(file.name || '') || (file.contentType || '').startsWith('image/');
      return isImage
        ? `<a href="${escapeHtml(file.url)}" target="_blank"><img class="img" src="${escapeHtml(file.url)}" alt="${escapeHtml(file.name)}"></a>`
        : `<a class="file" href="${escapeHtml(file.url)}" target="_blank">📎 ${escapeHtml(file.name)}</a>`;
    })
    .join('');
  const embeds = message.embeds.length
    ? message.embeds
        .map((embed) => `<div class="embed"><b>${escapeHtml(embed.title || 'Embed')}</b>${embed.description ? `<p>${escapeHtml(embed.description)}</p>` : ''}</div>`)
        .join('')
    : '';
  return `
    <div class="msg">
      <img class="avatar" src="${avatar}" alt="">
      <div class="body">
        <div class="meta"><span class="name">${escapeHtml(author.tag)}</span><span class="time">${escapeHtml(time)}</span></div>
        <div class="text">${escapeHtml(message.content).replace(/\n/g, '<br>')}</div>
        ${attachments}${embeds}
      </div>
    </div>`;
}

function renderHtml({ ticket, channel, messages }) {
  const rows = messages.map(renderMessage).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pulse transcript · ${escapeHtml(channel.name)}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0b2226; color: #d8f3ef; font: 15px/1.5 "Segoe UI", system-ui, sans-serif; }
  header { background: #0e2f33; border-bottom: 2px solid #2ee6c5; padding: 22px 24px; }
  h1 { margin: 0 0 6px; font-size: 22px; color: #2ee6c5; letter-spacing: .5px; }
  .sub { color: #8fb9b5; font-size: 13px; }
  main { max-width: 900px; margin: 0 auto; padding: 22px 16px 60px; }
  .msg { display: flex; gap: 12px; padding: 12px 0; border-bottom: 1px solid #13383c; }
  .avatar { width: 40px; height: 40px; border-radius: 50%; background: #0e2f33; flex: 0 0 40px; }
  .body { flex: 1; min-width: 0; }
  .meta { display: flex; gap: 10px; align-items: baseline; }
  .name { font-weight: 600; color: #eafffb; }
  .time { color: #6f9693; font-size: 12px; }
  .text { white-space: normal; margin-top: 2px; }
  .img { max-width: 340px; border-radius: 8px; margin-top: 8px; display: block; }
  .file { display: inline-block; margin-top: 8px; color: #2ee6c5; }
  .embed { margin-top: 8px; padding: 10px 12px; border-left: 3px solid #2ee6c5; background: #0e2f33; border-radius: 6px; }
  .embed p { margin: 4px 0 0; color: #b9dcd8; }
  footer { text-align: center; color: #6f9693; font-size: 12px; padding: 20px; }
  .tag { display: inline-block; background: #0e2f33; border: 1px solid #1d4a4e; color: #2ee6c5; padding: 2px 8px; border-radius: 999px; font-size: 12px; margin-right: 6px; }
</style>
</head>
<body>
<header>
  <h1>Pulse ticket transcript</h1>
  <div class="sub">#${escapeHtml(channel.name)} · ${escapeHtml(ticket.type)} · ${escapeHtml(ticket.status)}</div>
  <div class="sub" style="margin-top:8px">
    <span class="tag">Opened by ${escapeHtml(ticket.user_id)}</span>
    <span class="tag">Priority ${escapeHtml(ticket.priority)}</span>
    <span class="tag">${messages.length} messages</span>
  </div>
</header>
<main>${rows || '<p class="sub">No messages.</p>'}</main>
<footer>Pulse · Made by Frz · 4VILL LABS</footer>
</body>
</html>`;
}

/** Save a transcript and return the file name. */
async function createTranscript(channel, ticket) {
  const messages = [];
  let lastId;
  // Up to 500 messages, oldest to newest.
  for (let page = 0; page < 5; page++) {
    const batch = await channel.messages.fetch({ limit: 100, before: lastId }).catch(() => null);
    if (!batch || batch.size === 0) break;
    messages.push(...batch.values());
    lastId = batch.last().id;
    if (batch.size < 100) break;
  }
  messages.reverse();

  const html = renderHtml({ ticket, channel, messages });
  const fileName = `ticket-${channel.name.replace(/[^a-z0-9-]/gi, '')}-${Date.now()}.html`;
  const filePath = path.join(transcriptsDir, fileName);
  await fs.promises.writeFile(filePath, html, 'utf8');
  return { fileName, filePath, count: messages.length };
}

module.exports = { createTranscript };
