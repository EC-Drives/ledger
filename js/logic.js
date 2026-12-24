// The rules of the app: matching, suggestions, bills and totals. No screen or network code, so all of it can be tested.

export const pad = (n) => String(n).padStart(2, '0');
export const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dayOf = (iso) => localDay(new Date(iso));
export const monthOf = (day) => day.slice(0, 7);
export const addDays = (day, n) => {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d + n));
};
const daysApart = (a, b) => Math.abs(Math.round((Date.parse(a + 'T00:00Z') - Date.parse(b + 'T00:00Z')) / 864e5));
const low = (s) => String(s || '').trim().toLowerCase();
const cents = (x) => Math.round(x * 100);

export const newId = (now = Date.now(), rnd = Math.random()) => `APP-${now.toString(36)}-${Math.floor(rnd * 1679616).toString(36).padStart(4, '0')}`.toUpperCase();

/** Newest version of each record wins. */
export function merge(...lists) {
  const by = new Map();
  for (const r of lists.flat()) {
    const old = by.get(r.id);
    if (!old || String(r.updated) > String(old.updated)) by.set(r.id, r);
  }
  return [...by.values()];
}

/** The file sent to the laptop. It always holds every entry, so only the newest one matters. */
export function packet(records, version, now = new Date()) {
  return {
    name: `ledger-phone-${localDay(now)}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.json`,
    text: `${JSON.stringify({ v: 1, kind: 'ledger-phone', made: now.toISOString(), app: version, records }, null, 1)}\n`,
  };
}

/** Says what a file picked by the user is: 'lists', 'entries', or 'other' for plain text. */
export function readFile(text) {
  let j;
  try { j = JSON.parse(text); } catch { return { kind: 'other' }; }
  if (j && j.kind === 'ledger-lists' && ['categories', 'payees', 'bills', 'cards'].every((k) => Array.isArray(j[k]))) return { kind: 'lists', lists: j };
  if (j && j.kind === 'ledger-phone' && Array.isArray(j.records) && j.records.every((r) => r && r.id && r.updated && r.date)) return { kind: 'entries', records: j.records };
  return { kind: 'other' };
}

/** The same purchase can arrive twice: once from the Apple Pay tap and once from the bank. */
export function groupCaptures(captures, minutes = 20) {
  const list = captures.filter((c) => c.kind !== 'ignore').sort((a, b) => (a.at < b.at ? -1 : 1));
  const groups = [];
  for (const c of list) {
    const twin = c.amount && groups.find((g) => g.currency === c.currency && cents(g.amount || 0) === cents(c.amount) && g.kind === c.kind &&
      !g.items.some((i) => i.source === c.source && i.from === c.from) && Math.abs(Date.parse(g.at) - Date.parse(c.at)) <= minutes * 60e3);
    if (twin) {
      twin.items.push(c);
      twin.shop = twin.shop || c.shop;
      twin.card = twin.card || c.card;
      continue;
    }
    groups.push({ ...c, items: [c] });
  }
  return groups;
}

const handledIds = (records) => new Set(records.filter((r) => !r.deleted).flatMap((r) => r.from || []));

/** Captures still waiting for a decision, newest first. */
export function waiting(captures, records) {
  const done = handledIds(records);
  return groupCaptures(captures).filter((g) => !g.items.some((i) => done.has(i.id))).reverse();
}

/** An entry already recorded that looks like this capture: typed by hand, or confirmed from another source (a late bank email after a tap). */
export function lookalike(group, records, captures = []) {
  if (group.currency !== 'MYR' || !group.amount) return null;
  const day = dayOf(group.at);
  const by = new Map(captures.map((c) => [c.id, c]));
  const sameSource = (r) => (r.from || []).some((id) => { const c = by.get(id); return !c || group.items.some((i) => i.source === c.source && i.from === c.from); });
  return records.find((r) => r.kind !== 'dismiss' && !r.deleted && !sameSource(r) && daysApart(r.date, day) <= 1 &&
    Math.abs(Math.abs(r.amount) - group.amount) <= Math.max(0.05, group.amount * 0.015)) || null;
}

// Shop words that give the category away. Anything confirmed by hand is learnt and beats these.
const SHOPS = [
  [/petron(as)?|shell|\bbhp\b|caltex|setel/i, 'Fuel'],
  [/grocer\b|jaya grocer|village grocer|aeon|lotus|mydin|cold storage|mercato|99 ?speed|family ?mart|7-?eleven|supermarket/i, 'Groceries'],
  [/watson|guardian|caring|big pharmacy|alpro|klinik|clinic|hospital|dental|farmasi|pharmacy/i, 'Healthcare'],
  [/tng|touch ?'?n ?go/i, 'Wallet and parking funding'],
  [/plus|toll|parking|parkir|flexiparking|smarttag/i, 'Tolls and parking'],
  [/grab\s*food|foodpanda|restoran|restaurant|cafe|kopi|coffee|starbucks|zus|bakery|kitchen|bistro|grill|sushi|ramen|noodle|pizza|burger|mcd|kfc|oldtown|dim sum|bak kut teh/i, 'Dining and takeaway'],
  [/grab|airasia ride|bolt|indrive|taxi/i, 'Taxi and ride hailing'],
  [/apple[_. ]?com|itunes|google|microsoft|openai|anthropic|claude|adobe|dropbox/i, 'Software and cloud subscriptions'],
  [/netflix|spotify|disney|tidal|youtube/i, 'Entertainment subscriptions'],
  [/uniqlo|zara|h&m|nike|adidas|padini/i, 'Clothing and footwear'],
  [/shopee|lazada|harvey norman|senheng|machines|switch/i, 'Electronics and appliances'],
  [/malaysia airlines|airasia|agoda|booking\.com|hotel|resort|airbnb/i, 'Travel and holidays'],
  [/u ?mobile|maxis|celcom|digi|unifi|time dotcom/i, 'Telephone and mobile'],
];

const shopKey = (s) => low(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim();

/** What was chosen the last time the same shop was confirmed. */
export function learnt(shop, records, amount = 0) {
  const k = shopKey(shop);
  if (!k) return null;
  const hit = records.filter((r) => r.shop && !r.deleted && shopKey(r.shop) === k && (!amount || cents(Math.abs(r.amount)) === cents(amount))).sort((a, b) => (a.updated < b.updated ? 1 : -1))[0];
  return hit ? { payee: hit.payee, category: hit.category, flow: hit.flow } : null;
}

const MEALS = [[5, 11, /bfast|breakfast/i], [11, 15, /lunch/i], [15, 18, /tea|coffee|dessert/i], [18, 24, /dinner|supper/i]];

/** Payees worth offering first, given a category (optional) and the time of day. */
export function topPayees(ref, records, { category = '', hour = null, limit = 8 } = {}) {
  const score = new Map();
  const add = (p, cat, flow, n) => {
    const k = low(p);
    const s = score.get(k) || { payee: p, category: cat, flow, n: 0 };
    s.n += n;
    score.set(k, s);
  };
  for (const p of ref.payees || []) add(p.payee, p.category, p.flow, p.times || 1);
  for (const r of records) if (r.kind !== 'dismiss' && !r.deleted && r.payee) add(r.payee, r.category, r.flow, 3);
  let list = [...score.values()].filter((s) => (category ? s.category === category : true));
  const meal = hour === null ? null : MEALS.find(([a, b]) => hour >= a && hour < b);
  const boost = (s) => (meal && s.category === 'Dining and takeaway' ? (meal[2].test(s.payee) ? 4 : /bfast|breakfast|lunch|dinner|supper/i.test(s.payee) ? 0.15 : 1) : 1);
  return list.sort((a, b) => b.n * boost(b) - a.n * boost(a) || a.payee.localeCompare(b.payee)).slice(0, limit);
}

export function suggest(group, ref, records) {
  // Several subscriptions can share one shop name (Apple bills them all as one), so the amount decides first.
  const bill = group.amount && group.currency === 'MYR' && (ref.bills || []).find((b) => b.amount && cents(b.amount) === cents(group.amount));
  const l = (group.amount && learnt(group.shop, records, group.amount)) || (bill && { payee: bill.match, category: bill.category, flow: flowOf(ref, bill.category) }) || learnt(group.shop, records);
  if (l) return { ...l, why: 'same as last time' };
  const exact = (ref.payees || []).find((p) => group.shop && low(p.payee) === low(group.shop));
  if (exact) return { payee: exact.payee, category: exact.category, flow: exact.flow, why: 'known payee' };
  const rule = SHOPS.find(([re]) => re.test(group.shop || group.text || ''));
  if (!rule) return { payee: '', category: '', flow: '', why: '' };
  const category = rule[1];
  const flow = flowOf(ref, category);
  const names = topPayees(ref, records, { category, hour: new Date(group.at).getHours(), limit: 1 });
  const payee = category === 'Dining and takeaway' || category === 'Fuel' ? '' : (names[0] || {}).payee || '';
  return { payee, category, flow, why: 'from the shop name' };
}

export const flowOf = (ref, category) => ((ref.categories || []).find((c) => c.category === category) || {}).flow || 'Living expense';
export const isMoneyIn = (flow) => flow === 'Income' || flow === 'Refund';

export function findPayee(ref, records, name) {
  const k = low(name);
  if (!k) return null;
  const mine = records.filter((r) => !r.deleted && low(r.payee) === k).sort((a, b) => (a.updated < b.updated ? 1 : -1))[0];
  if (mine) return { payee: mine.payee, category: mine.category, flow: mine.flow };
  const p = (ref.payees || []).find((x) => low(x.payee) === k);
  return p ? { payee: p.payee, category: p.category, flow: p.flow } : null;
}

/** Regular bills whose day has come this month and that nobody has recorded yet. */
export function billsDue(ref, records, captures, today = localDay(), grace = 2) {
  const month = monthOf(today);
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const mine = records.filter((r) => !r.deleted && r.kind !== 'dismiss');
  const skipped = new Set(records.filter((r) => r.kind === 'dismiss' && !r.deleted && r.bill).map((r) => r.bill));
  const open = waiting(captures, records);
  return (ref.bills || []).filter((b) => b.active !== false).map((b) => ({ ...b, date: `${month}-${pad(Math.min(b.day, last))}`, key: `${b.bill}|${month}` })).filter((b) => {
    if (ref.start && b.date < ref.start) return false;
    if (b.date > today || skipped.has(b.key)) return false;
    const paid = (r) => (r.bill === b.key) || (monthOf(r.date) === month && (low(r.payee) === low(b.match) || low(r.payee) === low(b.bill))) ||
      (b.amount && r.category === b.category && Math.abs(Math.abs(r.amount) - b.amount) < 0.011 && daysApart(r.date, b.date) <= 6);
    if (mine.some(paid)) return false;
    return !(b.amount && open.some((g) => g.amount && Math.abs(g.amount - b.amount) < 0.011 && daysApart(dayOf(g.at), b.date) <= grace + 4));
  }).sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function monthTotals(records, ref, month) {
  const rows = records.filter((r) => !r.deleted && r.kind !== 'dismiss' && monthOf(r.date) === month);
  const group = new Map((ref.categories || []).map((c) => [c.category, c.group]));
  const out = { spent: 0, loans: 0, income: 0, other: 0, groups: [], count: rows.length };
  const g = new Map();
  for (const r of rows) {
    const x = -cents(r.amount);
    if (r.flow === 'Living expense') {
      out.spent += x;
      const k = group.get(r.category) || 'Other';
      g.set(k, (g.get(k) || 0) + x);
    } else if (r.flow === 'Debt repayment') out.loans += x;
    else if (isMoneyIn(r.flow)) out.income -= x;
    else out.other += x;
  }
  for (const k of ['spent', 'loans', 'income', 'other']) out[k] /= 100;
  out.groups = [...g].map(([name, v]) => ({ name, value: v / 100 })).sort((a, b) => b.value - a.value);
  return out;
}

export function toCsv(records) {
  const q = (v) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
  const cols = ['id', 'date', 'payee', 'flow', 'category', 'amount', 'card', 'shop', 'note'];
  return [cols.join(','), ...records.filter((r) => !r.deleted && r.kind !== 'dismiss').sort((a, b) => (a.date < b.date ? -1 : 1)).map((r) => cols.map((c) => q(r[c])).join(','))].join('\r\n');
}
