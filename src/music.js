'use strict';

/**
 * Music through Lavalink v4.
 * Small self-contained client: REST for loading tracks, WebSocket for the player.
 * If LAVALINK_URL or LAVALINK_KEY is empty, music commands say it is not set up.
 */

const { WebSocket } = require('ws');
const { PermissionsBitField } = require('discord.js');
const config = require('./config');

const NOT_SET_UP = 'Music is not set up yet. The owner must add `LAVALINK_URL` and `LAVALINK_KEY` to the bot settings.';

function toHttp(url) {
  return url.replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/+$/, '');
}

class Music {
  constructor(client) {
    this.client = client;
    this.players = new Map(); // guildId -> player
    this.voice = new Map(); // guildId -> { sessionId, token, endpoint }
    this.ws = null;
    this.sessionId = null;
    this.ready = false;
    this.retryTimer = null;
    this.closed = false;

    if (!this.enabled) return;
    this.client.on('raw', (packet) => this.onRaw(packet));
    this.openSocket();
  }

  get enabled() {
    return config.musicEnabled;
  }

  /* ------------------------------------------------------------- websocket */

  openSocket() {
    if (!config.musicEnabled || this.closed) return;
    const base = config.lavalink.url;
    const wsUrl = base.replace(/^http/i, 'ws').replace(/\/+$/, '');
    const url = `${wsUrl}/v4/websocket?clientName=Pulse&userId=${this.client.user?.id || ''}`;

    try {
      this.ws = new WebSocket(url, { headers: { Authorization: config.lavalink.key } });
    } catch (err) {
      console.error('[Pulse] Lavalink socket error:', err.message);
      this.scheduleReconnect();
      return;
    }

    this.ws.on('open', () => console.log('[Pulse] Music connected to Lavalink.'));
    this.ws.on('message', (raw) => this.onLavalinkMessage(raw));
    this.ws.on('close', () => {
      this.ready = false;
      this.sessionId = null;
      if (this.closed) return;
      console.warn('[Pulse] Lavalink connection closed. I will retry.');
      this.scheduleReconnect();
    });
    this.ws.on('error', (err) => {
      console.error('[Pulse] Lavalink:', err.message);
    });
  }

  scheduleReconnect() {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.openSocket();
    }, 10000);
  }

  onLavalinkMessage(raw) {
    let payload;
    try {
      payload = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (payload.op === 'ready') {
      this.sessionId = payload.sessionId;
      this.ready = true;
      for (const guildId of this.players.keys()) this.tryStart(guildId);
      return;
    }
    if (payload.op === 'trackEnd') {
      const player = this.players.get(payload.guildId);
      if (!player) return;
      if (['FINISHED', 'LOAD_FAILED'].includes(payload.reason)) {
        player.current = null;
        this.playNext(payload.guildId);
      }
      return;
    }
    if (payload.op === 'trackException') {
      console.error('[Pulse] Track failed:', payload.exception?.message || 'unknown error');
      const player = this.players.get(payload.guildId);
      if (player) {
        player.current = null;
        this.playNext(payload.guildId);
      }
    }
  }

  send(payload) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }

  /* ------------------------------------------------------------------ rest */

  async rest(pathname) {
    const res = await fetch(`${toHttp(config.lavalink.url)}${pathname}`, {
      headers: { Authorization: config.lavalink.key },
    });
    if (!res.ok) throw new Error(`Lavalink HTTP ${res.status}`);
    return res.json();
  }

  /* --------------------------------------------------------------- players */

  onRaw(packet) {
    if (!config.musicEnabled || !packet?.t || !packet?.d) return;
    const data = packet.d;
    const guildId = data.guild_id;
    if (!guildId) return;

    if (packet.t === 'VOICE_SERVER_UPDATE') {
      const voice = this.voice.get(guildId) || {};
      this.voice.set(guildId, { ...voice, token: data.token, endpoint: data.endpoint });
      this.tryStart(guildId);
      return;
    }

    if (packet.t === 'VOICE_STATE_UPDATE' && data.user_id === this.client.user?.id) {
      if (!data.channel_id) {
        this.players.delete(guildId);
        this.voice.delete(guildId);
        return;
      }
      const voice = this.voice.get(guildId) || {};
      this.voice.set(guildId, { ...voice, sessionId: data.session_id, channelId: data.channel_id });
      this.tryStart(guildId);
    }
  }

  async ensurePlayer(guild, voiceChannel, textChannel) {
    let player = this.players.get(guild.id);
    if (!player) {
      player = { queue: [], current: null, voiceChannelId: null, textChannelId: null, voiceSent: false };
      this.players.set(guild.id, player);
    }
    player.textChannelId = textChannel.id;

    const me = guild.members.me;
    if (me?.voice?.channelId !== voiceChannel.id || !player.voiceChannelId) {
      player.voiceChannelId = voiceChannel.id;
      player.voiceSent = false;
      // Ask Discord to move the bot into the voice channel. Lavalink takes over after that.
      guild.shard.send({
        op: 4,
        d: { guild_id: guild.id, channel_id: voiceChannel.id, self_mute: false, self_deaf: true },
      });
    }
    return player;
  }

  /** Send voice data and play the next track when everything is ready. */
  tryStart(guildId) {
    const player = this.players.get(guildId);
    const voice = this.voice.get(guildId);
    if (!player || !voice?.sessionId || !voice?.token || !voice?.endpoint || !this.ready) return;

    if (!player.voiceSent) {
      this.send({
        op: 'voiceUpdate',
        guildId,
        sessionId: voice.sessionId,
        event: { token: voice.token, endpoint: voice.endpoint },
      });
      player.voiceSent = true;
    }
    if (!player.current && player.queue.length) this.playNext(guildId);
  }

  playNext(guildId) {
    const player = this.players.get(guildId);
    if (!player) return null;
    player.current = player.queue.shift() || null;
    if (!player.current) {
      this.send({ op: 'stop', guildId });
      return null;
    }
    this.send({ op: 'play', guildId, track: { encoded: player.current.encoded } });
    return player.current;
  }

  async load(query) {
    const identifier = /^https?:\/\//i.test(query) ? query : `ytsearch:${query}`;
    const json = await this.rest(`/v4/loadtracks?identifier=${encodeURIComponent(identifier)}`);
    if (json.loadType === 'empty') return { error: `I found nothing for **${query.slice(0, 100)}**.` };
    if (json.loadType === 'error') {
      return { error: `Lavalink could not load that: ${json.data?.message || 'unknown error'}` };
    }
    const list = Array.isArray(json.data)
      ? json.data
      : json.data?.tracks
        ? json.data.tracks
        : json.data
          ? [json.data]
          : [];
    const tracks = list.filter((t) => t?.encoded);
    if (!tracks.length) return { error: `I found nothing for **${query.slice(0, 100)}**.` };
    return { tracks, playlist: json.loadType === 'playlist' ? json.data?.info?.name : null };
  }

  /* ---------------------------------------------------------------- public */

  /** Add a track or playlist. Returns { error } or { added, player }. */
  async play({ guild, member, textChannel, query }) {
    if (!this.enabled) return { error: NOT_SET_UP };
    if (!this.ready) return { error: 'The music service is waking up. Try again in a few seconds.' };

    const voiceChannel = member?.voice?.channel;
    if (!voiceChannel) return { error: 'Join a voice channel first, then ask me to play.' };
    const perms = voiceChannel.permissionsFor(guild.members.me);
    if (!perms?.has(PermissionsBitField.Flags.Connect) || !perms?.has(PermissionsBitField.Flags.Speak)) {
      return { error: `I need **Connect** and **Speak** in ${voiceChannel}.` };
    }

    let loaded;
    try {
      loaded = await this.load(query);
    } catch (err) {
      return { error: `The music service did not answer: ${err.message}` };
    }
    if (loaded.error) return { error: loaded.error };

    const player = await this.ensurePlayer(guild, voiceChannel, textChannel);
    const playingNow = !player.current;
    const first = loaded.tracks[0];
    player.queue.push(...loaded.tracks);
    if (player.queue.length > 500) player.queue.length = 500;
    this.tryStart(guild.id);

    return {
      first,
      count: loaded.tracks.length,
      playlist: loaded.playlist,
      playingNow,
    };
  }

  /** Skip the current track. */
  skip(guildId) {
    const player = this.players.get(guildId);
    if (!player?.current) return null;
    const skipped = player.current;
    player.current = null;
    // Ask Lavalink to stop the current track, then play the next one.
    this.send({ op: 'stop', guildId });
    setTimeout(() => this.playNext(guildId), 250);
    return skipped;
  }

  /** Clear the queue and leave the voice channel. */
  stop(guild, guildId) {
    const player = this.players.get(guildId);
    if (player) {
      player.queue = [];
      player.current = null;
      this.send({ op: 'stop', guildId });
      this.send({ op: 'destroy', guildId });
      this.players.delete(guildId);
    }
    this.voice.delete(guildId);
    guild.shard.send({ op: 4, d: { guild_id: guild.id, channel_id: null, self_mute: false, self_deaf: false } });
  }

  /** Current + queued tracks for /queue. */
  queue(guildId) {
    const player = this.players.get(guildId);
    if (!player) return { current: null, queue: [] };
    return { current: player.current, queue: player.queue.slice(0, 10), total: player.queue.length };
  }

  shutdown() {
    this.closed = true;
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
  }
}

let instance = null;

/** One music manager per client. */
function getMusic(client) {
  if (!instance) instance = new Music(client);
  return instance;
}

module.exports = { getMusic, NOT_SET_UP };
