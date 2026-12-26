'use strict';

/**
 * Music commands: play, skip, stop, queue.
 * Everything goes through Lavalink. When it is not configured,
 * the commands answer with a friendly message instead of an error.
 */

const config = require('../config');
const ui = require('../ui');
const { getMusic, NOT_SET_UP } = require('../music');
const { cut } = require('../utils');

const T = config.theme;
const LIVE_MUSIC = config.musicEnabled;

function notSetUp(ctx) {
  return ctx.reply({ embeds: [ui.warn(NOT_SET_UP, '🎵 Music is not set up')] });
}

function trackLine(track, index) {
  const length = track.info?.length ? `${Math.floor(track.info.length / 60000)}:${String(Math.floor((track.info.length % 60000) / 1000)).padStart(2, '0')}` : '?:??';
  const title = cut(track.info?.title || 'Unknown track', 70);
  const link = track.info?.uri ? `[${title}](${track.info.uri})` : title;
  return `${index ? `${index}.` : '▶️'} ${link} · \`${length}\``;
}

const play = {
  name: 'play',
  aliases: ['p'],
  description: 'Play a song or a playlist in your voice channel.',
  usage: 'play <song name or link>',
  category: 'Music',
  args: [{ name: 'query', type: 'string', description: 'Song name or URL', required: true, rest: true }],
  async run(ctx) {
    if (!LIVE_MUSIC) return notSetUp(ctx);
    const music = getMusic(ctx.client);
    await ctx.defer();

    const result = await music.play({
      guild: ctx.guild,
      member: ctx.member,
      textChannel: ctx.channel,
      query: ctx.params.query,
    });

    const payload = result.error
      ? { embeds: [ui.error(result.error, '🎵 Music')] }
      : {
          embeds: [ui.embed({
            title: result.playingNow ? '🎶 Playing now' : '🎶 Added to the queue',
            description: result.playlist
              ? `**Playlist:** ${cut(result.playlist, 100)}\n**${result.count}** tracks added.`
              : trackLine(result.first, 0),
            fields: [{ name: '🎧 Channel', value: `${ctx.member.voice.channel}`, inline: true }],
            color: T.accent,
            thumbnail: ctx.client.user.displayAvatarURL(),
          })],
        };

    if (ctx.interaction) return ctx.interaction.editReply(payload);
    return ctx.channel.send(payload);
  },
};

const skip = {
  name: 'skip',
  description: 'Skip the current song.',
  usage: 'skip',
  category: 'Music',
  async run(ctx) {
    if (!LIVE_MUSIC) return notSetUp(ctx);
    const music = getMusic(ctx.client);
    const skipped = music.skip(ctx.guild.id);
    if (!skipped) return ctx.reply({ embeds: [ui.info('Nothing is playing right now.', '🎵 Music')] });
    const next = music.queue(ctx.guild.id).current;
    return ctx.reply({
      embeds: [ui.ok(`Skipped **${cut(skipped.info?.title || 'the track', 80)}**.${next ? `\n▶️ Now: **${cut(next.info?.title || 'next track', 80)}**` : ''}`, '⏭️ Skipped')],
    });
  },
};

const stop = {
  name: 'stop',
  description: 'Stop the music and leave the voice channel.',
  usage: 'stop',
  category: 'Music',
  async run(ctx) {
    if (!LIVE_MUSIC) return notSetUp(ctx);
    const music = getMusic(ctx.client);
    music.stop(ctx.guild, ctx.guild.id);
    return ctx.reply({ embeds: [ui.ok('Music stopped. I left the voice channel.', '⏹️ Stopped')] });
  },
};

const queue = {
  name: 'queue',
  aliases: ['q'],
  description: 'Show the current song and what comes next.',
  usage: 'queue',
  category: 'Music',
  async run(ctx) {
    if (!LIVE_MUSIC) return notSetUp(ctx);
    const music = getMusic(ctx.client);
    const data = music.queue(ctx.guild.id);
    if (!data.current && !data.queue.length) {
      return ctx.reply({ embeds: [ui.info('The queue is empty. Start with `/play`.', '🎵 Queue')] });
    }
    const fields = [];
    if (data.current) fields.push({ name: '▶️ Now playing', value: trackLine(data.current, 0) });
    if (data.queue.length) {
      fields.push({
        name: `📜 Next up (${data.total - data.queue.length} more)`,
        value: data.queue.map((track, i) => trackLine(track, i + 1)).join('\n').slice(0, 1024),
      });
    }
    return ctx.reply({ embeds: [ui.embed({ title: '🎵 Queue', fields, color: T.accent })] });
  },
};

module.exports = [play, skip, stop, queue];
