// Turns a raw capture (an Apple Pay tap, a bank alert email, an app notification) into an amount, a shop and a card.
// To support another bank or wording later, add a pattern here and a case in test/tests.js.

const CURRENCY = { RM: 'MYR', 'US$': 'USD', $: 'USD', 'S$': 'SGD', 'A$': 'AUD', '€': 'EUR', '£': 'GBP', RP: 'IDR', '฿': 'THB' };
const CODES = 'MYR|RM|USD|SGD|AUD|EUR|GBP|IDR|THB|JPY|CNY|HKD|US\\$|S\\$|A\\$|\\$|€|£|Rp|฿';
const NUM = '\\d[\\d,]*(?:\\.\\d{1,2})?';
const BEFORE = new RegExp(`(^|[^A-Za-z])(${CODES})\\s?(-?${NUM})`, 'gi');
const AFTER = new RegExp(`(${NUM})\\s?(MYR|RM|USD|SGD|AUD|EUR|GBP|IDR|THB|JPY|CNY|HKD)\\b`, 'gi');
const ONLY = new RegExp(`^${NUM}$`);

// Messages that must never be kept: sign-in codes and the like.
const SECRET = /\b(TAC|OTP|one[- ]?time|passcode|verification code|security code|kod pengesahan|do not share|jangan (dedah|kongsi))\b/i;
// Bank messages that are not a purchase.
const NOT_SPENDING = /\b(declined|unsuccessful|failed|rejected|tidak berjaya|payment (is )?due|statement (is )?ready|minimum payment|you have received|funds received|telah diterima)\b/i;
const REFUND = /\b(refund(ed)?|revers(al|ed)|credited)\b/i;

/** The first amount in the text that is not zero (some banks start every message with "RM0"). */
export function money(text) {
  const t = String(text || '');
  let hits = [...t.matchAll(BEFORE)].map((m) => [m[2], m[3]]);
  if (!hits.length) hits = [...t.matchAll(AFTER)].map((m) => [m[2], m[1]]);
  if (!hits.length && ONLY.test(t.trim())) hits = [['MYR', t.trim()]];
  for (const [code, num] of hits) {
    const amount = Math.abs(Math.round(parseFloat(num.replace(/,/g, '')) * 100) / 100);
    if (amount) return { amount, currency: CURRENCY[code.toUpperCase()] || code.toUpperCase() };
  }
  return null;
}

const tidy = (s, longest = 400) => String(s || '').replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, longest); // \p{C}: hidden characters

// The words after "at" or "di", up to the end of the phrase.
function shopIn(text) {
  const m = text.match(/\b(?:at|di|@)\s+(.+?)(?=\s+(?:on|pada|for|using|with|dated|bertarikh)\b|\.\s|\.$|,\s|\n|$)/i);
  const s = m ? tidy(m[1]) : '';
  return /^\d{1,2}[:.]\d{2}/.test(s) ? '' : s;
}

function cardIn(text) {
  const m = text.match(/(?:ending|ending with|ending in|berakhir|\*{2,}|x{2,}|-)\s*(\d{4})\b/i);
  return m ? m[1] : '';
}

const fields = (lines) => {
  const f = {};
  for (const l of lines) {
    const m = l.match(/^\s*([a-z]+)\s*:\s*(.*)$/i);
    if (m) f[m[1].toLowerCase()] = m[2].trim();
  }
  return f;
};

/** comment: {id, body, created_at}, written by a shortcut and never trusted. Returns {id, at, source, kind, ...}; kind is 'spend', 'refund', 'unclear' or 'ignore'. */
export function parseCapture(comment) {
  const body = String(comment.body || '').slice(0, 4000).replace(/\r/g, '');
  const [first, ...rest] = body.split('\n');
  const [src, ...who] = first.trim().split(/\s+/);
  const source = (src || '').toLowerCase();
  const base = { id: comment.id, at: comment.created_at, source: source.slice(0, 20), from: tidy(who.join(' '), 60), text: '' };
  if (source === 'wallet') {
    const f = fields(rest);
    const v = money(f.amount);
    const shop = tidy(f.shop || f.merchant, 120);
    return { ...base, kind: v ? 'spend' : 'unclear', ...(v || {}), shop, card: tidy(f.card, 80), text: tidy(rest.join(' ')) };
  }
  const text = tidy(['email', 'note', 'message'].includes(source) ? rest.join('\n') : body);
  if (SECRET.test(text)) return { ...base, kind: 'ignore', text: '(a security message, not kept)' };
  if (NOT_SPENDING.test(text)) return { ...base, kind: 'ignore', text };
  const v = money(text);
  const out = { ...base, text, shop: shopIn(text).slice(0, 120), card: cardIn(text), ...(v || {}) };
  out.kind = v ? (REFUND.test(text) ? 'refund' : 'spend') : 'unclear';
  return out;
}
