'use strict';

/**
 * The 5 ticket types shown in the ticket panel.
 * Each one has its own emoji, description and a short form (3 to 4 questions).
 */

const TICKET_TYPES = [
  {
    key: 'website',
    emoji: '🌐',
    label: 'Website',
    description: 'A one-page site, a shop, a portfolio or a landing page.',
    intro: 'Website work. One-page gym or shop sites start at Rs 499 with the first month free.',
    questions: [
      { label: 'What kind of site?', placeholder: 'Gym, shop, portfolio, landing page…', paragraph: false, required: true },
      { label: 'What should it show?', placeholder: 'Pages, text, prices, photos you already have…', paragraph: true, required: true },
      { label: 'Do you have a host and domain?', placeholder: 'Yes, no, or I need help with both', paragraph: false, required: true },
      { label: 'Budget or deadline', placeholder: 'For example Rs 499, or "not sure yet"', paragraph: false, required: false },
    ],
  },
  {
    key: 'app',
    emoji: '🧩',
    label: 'App or tool',
    description: 'A business app or a small tool that does one job well.',
    intro: 'App and tool work. Each job gets a price on request.',
    questions: [
      { label: 'What should it do?', placeholder: 'Tell me the main job in a few lines', paragraph: true, required: true },
      { label: 'Who will use it?', placeholder: 'You, your staff, your customers…', paragraph: false, required: true },
      { label: 'Where will it run?', placeholder: 'Windows, phone, web, inside Discord…', paragraph: false, required: false },
      { label: 'Budget or deadline', placeholder: 'For example Rs 5000, or "not sure yet"', paragraph: false, required: false },
    ],
  },
  {
    key: 'automation',
    emoji: '⚙️',
    label: 'Automation',
    description: 'Connect two apps, remove repeat work, send things on time.',
    intro: 'Automation work. Priced on request, based on the apps and the steps.',
    questions: [
      { label: 'What should be automated?', placeholder: 'The repeat job you want gone', paragraph: true, required: true },
      { label: 'Which apps are involved?', placeholder: 'WhatsApp, Sheets, Gmail, Discord, a website…', paragraph: false, required: true },
      { label: 'What starts it?', placeholder: 'A new order, a form, a time of day, a message…', paragraph: false, required: false },
      { label: 'Budget or deadline', placeholder: 'For example Rs 2000, or "not sure yet"', paragraph: false, required: false },
    ],
  },
  {
    key: 'billing',
    emoji: '🧾',
    label: 'Order or billing',
    description: 'A question about an order, an invoice, a change or an edit.',
    intro: 'Order and billing help. Edits after the free first month are Rs 100 each.',
    questions: [
      { label: 'What is this about?', placeholder: 'An order, an invoice, a change, a fix…', paragraph: false, required: true },
      { label: 'Describe it', placeholder: 'What happened, and what should change?', paragraph: true, required: true },
      { label: 'Order or invoice ID', placeholder: 'If you have one', paragraph: false, required: false },
    ],
  },
  {
    key: 'other',
    emoji: '❓',
    label: 'Something else',
    description: 'Ask a question or talk about a job that is not listed.',
    intro: 'Anything else. A real person reads every ticket.',
    questions: [
      { label: 'What do you need?', placeholder: 'Your question or request', paragraph: true, required: true },
      { label: 'How can I reach you?', placeholder: 'Discord, email, or both', paragraph: false, required: false },
      { label: 'Best time to reply', placeholder: 'Morning, evening, any time…', paragraph: false, required: false },
    ],
  },
];

function getType(key) {
  return TICKET_TYPES.find((type) => type.key === key) || null;
}

module.exports = { TICKET_TYPES, getType };
