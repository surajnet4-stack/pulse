'use strict';

/**
 * Reads status.json (projects + sites) and checks if the sites are up.
 * The file is loaded from the public GitHub repo and cached, so /status works
 * without any private API and without the bot slowing down.
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const LOCAL_FILE = path.join(__dirname, '..', 'status.json');
const REFRESH_MS = 10 * 60 * 1000; // 10 minutes

let cache = null;
let lastRefresh = 0;

function readLocal() {
  try {
    return JSON.parse(fs.readFileSync(LOCAL_FILE, 'utf8'));
  } catch (err) {
    console.error('[Pulse] Could not read the local status.json:', err.message);
    return null;
  }
}

/** Get status.json. Cached for 10 minutes. Falls back to the local copy. */
async function getStatus() {
  if (cache && Date.now() - lastRefresh < REFRESH_MS) return cache;
  try {
    const res = await fetch(config.statusUrl, { headers: { 'cache-control': 'no-cache' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    cache = await res.json();
    lastRefresh = Date.now();
    return cache;
  } catch {
    cache = readLocal() || cache || { projects: [], sites: [] };
    lastRefresh = Date.now();
    return cache;
  }
}

/** Count projects by status. */
function countProjects(projects = []) {
  const counts = { total: projects.length, finished: 0, ongoing: 0, pending: 0 };
  for (const project of projects) {
    const status = String(project.status || '').toLowerCase();
    if (status === 'finished' || status === 'done' || status === 'live') counts.finished += 1;
    else if (status === 'pending' || status === 'planned') counts.pending += 1;
    else counts.ongoing += 1;
  }
  return counts;
}

/** Fetch one URL with a timeout. Returns up status and latency in ms. */
async function pingUrl(url, timeoutMs = 6000) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal, redirect: 'follow' });
    return { up: res.ok, code: res.status, latency: Date.now() - started };
  } catch (err) {
    return { up: false, code: err.name === 'AbortError' ? 'timeout' : 'error', latency: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

/** Check every site in status.json at the same time. */
async function checkSites(sites = []) {
  const calls = sites.slice(0, 10).map(async (site) => {
    const result = await pingUrl(site.url);
    return { name: site.name || site.url, url: site.url, ...result };
  });
  return Promise.all(calls);
}

module.exports = { getStatus, readLocal, countProjects, pingUrl, checkSites };
