'use strict';

/**
 * /ask - answers only from faq.json.
 * If the AI cannot find the answer in the file, the bot says:
 * "I don't know, email Frz" and nothing more.
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const FAQ_FILE = path.join(__dirname, '..', 'faq.json');
const FALLBACK = "I don't know, email Frz";

let faqCache = null;

function getFaq() {
  if (faqCache) return faqCache;
  faqCache = JSON.parse(fs.readFileSync(FAQ_FILE, 'utf8'));
  return faqCache;
}

function systemPrompt(faq) {
  return [
    'You are Pulse, the helper bot of the 4VILL LABS Discord server.',
    'You answer ONLY from the FAQ data below. The FAQ is your only source of truth.',
    'Never invent prices, dates, promises, links or features.',
    `If the answer is not clearly in the FAQ, answer exactly: ${FALLBACK}`,
    'Keep every answer under 700 characters, plain text, no markdown headings, friendly tone.',
    `FAQ data: ${JSON.stringify(faq)}`,
  ].join('\n');
}

/** Ask the AI. Returns { text, offline }. */
async function ask(question) {
  if (!config.ai.apiKey) {
    return { text: 'The AI is not set up yet. Email Frz: suraj.net4@gmail.com', offline: true };
  }
  const faq = getFaq();
  const body = {
    model: config.ai.model,
    temperature: 0.2,
    max_tokens: 500,
    messages: [
      { role: 'system', content: systemPrompt(faq) },
      { role: 'user', content: String(question).slice(0, 1500) },
    ],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(`${config.ai.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.ai.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[Pulse] AI error:', res.status, detail.slice(0, 300));
      return { text: 'The AI is busy right now. Try again in a minute, or email Frz: suraj.net4@gmail.com', offline: true };
    }
    const json = await res.json();
    const text = json?.choices?.[0]?.message?.content?.trim();
    if (!text) return { text: FALLBACK, offline: false };
    return { text: text.slice(0, 1800), offline: false };
  } catch (err) {
    console.error('[Pulse] AI request failed:', err.message);
    return { text: 'The AI is not reachable right now. Email Frz: suraj.net4@gmail.com', offline: true };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { ask, getFaq, FALLBACK };
