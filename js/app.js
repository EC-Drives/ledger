import { VERSION, OWNER, REPO, API } from './config.js';
import * as S from './store.js';
import { newCode } from './vault.js';
import { localDay, dayOf, addDays, monthOf, newId, waiting, lookalike, suggest, topPayees, findPayee, flowOf, isMoneyIn, billsDue, monthTotals, toCsv } from './logic.js';

const { state } = S;
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ small helpers
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && k !== 'list' && k !== 'form') e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat(9)) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const rm = (x, dp = 2) => `RM${Math.abs(x).toLocaleString('en-MY', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const nice = (day, long) => {
  const t = localDay();
  if (day === t) return 'Today';
  if (day === addDays(t, -1)) return 'Yesterday';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: long ? 'long' : 'short', day: 'numeric', month: 'short' });
};
const monthName = (m) => { const [y, n] = m.split('-').map(Number); return new Date(y, n - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
const dated = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

let toastTimer;
function toast(text, action, run) {
  const t = $('toast');
  t.replaceChildren(h('span', {}, text), action ? h('button', { type: 'button', onclick: () => { t.hidden = true; run(); } }, action) : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 7000 : 3500);
}

// ------------------------------------------------------------------ the entry form (used to add, confirm and edit)
const lastCard = () => localStorage.getItem('ledger.card') || '';
const setLastCard = (c) => { try { localStorage.setItem('ledger.card', c); } catch { /* private window */ } };

function entryForm({ start = {}, saveLabel = 'Save', onSave, onCancel, onDelete, focusAmount }) {
  const v = { amount: '', payee: '', category: '', flow: '', date: localDay(), card: lastCard(), note: '', dir: 'out', ...start };
  let picked = Boolean(v.category); // true once the category came from the user or a known payee
  const amount = h('input', { class: 'amount', id: 'f-amount', type: 'text', inputMode: 'decimal', autocomplete: 'off', placeholder: '0.00', value: v.amount, 'aria-label': 'Amount in ringgit', enterKeyHint: 'next' });
  const payee = h('input', { id: 'f-payee', type: 'text', autocomplete: 'off', autocapitalize: 'off', placeholder: 'e.g. lunch', value: v.payee, enterKeyHint: 'done' });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Usual payees' });
  const category = h('select', { id: 'f-category' });
  const date = h('input', { id: 'f-date', type: 'date', value: v.date, max: addDays(localDay(), 31) });
  const note = h('input', { id: 'f-note', type: 'text', autocomplete: 'off', placeholder: 'Optional', value: v.note });
  const cards = h('select', { id: 'f-card' }, h('option', { value: '' }, 'Not sure'), [...new Set([...state.ref.cards, v.card].filter(Boolean))].map((c) => h('option', { value: c }, c)));
  cards.value = v.card;
  const error = h('p', { class: 'error', role: 'alert' });
  const dir = h('div', { class: 'seg', role: 'group', 'aria-label': 'Direction' });

  const drawDir = () => dir.replaceChildren(...[['out', 'Money out'], ['in', 'Money in']].map(([k, label]) =>
    h('button', { type: 'button', 'aria-pressed': String(v.dir === k), onclick: () => { v.dir = k; if (v.category && isMoneyIn(flowOf(state.ref, v.category)) !== (k === 'in')) { v.category = ''; picked = false; } drawDir(); drawCats(); drawChips(); } }, label)));
  function drawCats() {
    const groups = new Map();
    for (const c of state.ref.categories) {
      if (isMoneyIn(c.flow) !== (v.dir === 'in')) continue;
      if (!groups.has(c.group)) groups.set(c.group, []);
      groups.get(c.group).push(c.category);
    }
    category.replaceChildren(h('option', { value: '' }, 'Choose a category'), ...[...groups].map(([g, list]) => h('optgroup', { label: g }, list.map((c) => h('option', { value: c }, c)))));
    category.value = v.category;
  }
  function choose(p) {
    v.payee = p.payee; v.category = p.category; v.flow = p.flow; picked = true;
    v.dir = isMoneyIn(p.flow) ? 'in' : 'out';
    payee.value = p.payee;
    drawDir(); drawCats(); drawChips(); check();
    const usual = (state.ref.payees || []).find((x) => x.payee === p.payee);
    if (!amount.value && usual && usual.usual) amount.value = usual.usual.toFixed(2);
    if (!amount.value) amount.focus();
  }
  function drawChips() {
    const typed = payee.value.trim().toLowerCase();
    let list = topPayees(state.ref, state.records, { hour: new Date().getHours(), limit: 400 }).filter((p) => isMoneyIn(p.flow) === (v.dir === 'in'));
    if (typed && typed !== v.payee.toLowerCase()) list = list.filter((p) => p.payee.toLowerCase().includes(typed));
    if (v.hintCategory && !typed) list = [...list.filter((p) => p.category === v.hintCategory), ...list.filter((p) => p.category !== v.hintCategory)];
    chips.replaceChildren(...list.slice(0, 6).map((p) => h('button', { type: 'button', 'aria-pressed': String(p.payee.toLowerCase() === payee.value.trim().toLowerCase()), onclick: () => choose(p) }, p.payee)));
  }
  function check() { error.textContent = ''; }

  payee.addEventListener('input', () => {
    v.payee = '';
    const known = findPayee(state.ref, state.records, payee.value);
    if (known && isMoneyIn(known.flow) === (v.dir === 'in')) { v.category = known.category; picked = true; drawCats(); } else if (picked && !start.category) { v.category = v.hintCategory || ''; picked = false; drawCats(); }
    drawChips(); check();
  });
  category.addEventListener('change', () => { v.category = category.value; picked = true; check(); });

  function submit(e) {
    e.preventDefault();
    const n = Number(amount.value.replace(/[,\s]|rm/gi, ''));
    const name = payee.value.trim();
    if (!(n > 0)) { error.textContent = 'Enter an amount.'; amount.focus(); return; }
    if (!name) { error.textContent = 'Say who or what it was.'; payee.focus(); return; }
    if (!category.value) { error.textContent = 'Choose a category. The app will remember it for next time.'; category.focus(); return; }
    if (!date.value) { error.textContent = 'Choose a date.'; date.focus(); return; }
    const flow = flowOf(state.ref, category.value);
    if (cards.value) setLastCard(cards.value);
    onSave({ date: date.value, payee: name, category: category.value, flow, amount: Math.round(n * 100) / 100 * (v.dir === 'in' ? 1 : -1), card: cards.value, note: note.value.trim() });
  }
  drawDir(); drawCats(); drawChips();
  const el = h('form', { class: 'entry', novalidate: true, onsubmit: submit },
    dir,
    h('div', { class: 'amount-row' }, h('span', { 'aria-hidden': 'true' }, 'RM'), amount),
    h('label', { htmlFor: 'f-payee' }, 'What for'), payee, chips,
    h('label', { htmlFor: 'f-category' }, 'Category'), category,
    h('div', { class: 'two' },
      h('div', {}, h('label', { htmlFor: 'f-date' }, 'Date'), date),
      h('div', {}, h('label', { htmlFor: 'f-card' }, 'Paid with'), cards)),
    h('label', { htmlFor: 'f-note' }, 'Note'), note,
    error,
    h('button', { class: 'primary', type: 'submit' }, saveLabel),
    onCancel || onDelete ? h('div', { class: 'row end' }, onDelete ? h('button', { type: 'button', class: 'plain danger', onclick: onDelete }, 'Delete') : '', onCancel ? h('button', { type: 'button', class: 'plain', onclick: onCancel }, 'Cancel') : '') : '');
  if (focusAmount) requestAnimationFrame(() => amount.focus());
  return el;
}

// ------------------------------------------------------------------ sheet
function sheet(title, build) {
  const d = $('sheet');
  const wipe = () => d.replaceChildren(); // keys and codes must not linger in a closed window
  const close = () => { d.close(); wipe(); };
  d.replaceChildren(h('header', {}, h('h2', {}, title), h('button', { type: 'button', class: 'plain', onclick: close }, 'Close')), build(close));
  d.oncancel = () => setTimeout(wipe);
  d.showModal();
  d.scrollTop = 0;
}

function editEntry(r) {
  sheet('Edit entry', (close) => entryForm({
    start: { ...r, amount: Math.abs(r.amount).toFixed(2), dir: isMoneyIn(r.flow) ? 'in' : 'out' },
    saveLabel: 'Save changes',
    onSave: async (e) => { await S.put({ ...r, ...e }); close(); toast('Changes saved'); },
    onDelete: async () => { await S.put({ ...r, deleted: true }); close(); toast('Entry deleted', 'Undo', () => S.put({ ...r, deleted: false })); },
  }));
}

// ------------------------------------------------------------------ screens
const screens = {
  add() {
    return [h('h1', {}, 'Add'), entryForm({
      focusAmount: matchMedia('(hover: hover)').matches,
      onSave: async (e) => {
        const r = { id: newId(), kind: 'entry', from: [], ...e };
        await S.put(r);
        draw();
        toast(`Saved: ${e.payee}, ${rm(e.amount)}`, 'Undo', () => S.put({ ...r, deleted: true }));
      },
    })];
  },

  confirm() {
    const groups = waiting(state.captures, state.records);
    const bills = billsDue(state.ref, state.records, state.captures);
    const out = [h('h1', {}, 'To confirm')];
    if (!groups.length && !bills.length) {
      out.push(h('div', { class: 'empty' }, h('p', {}, state.captures.length || state.records.length ? 'Nothing waiting. You are up to date.' : 'Card payments and regular bills will appear here.'),
        state.captures.length ? '' : h('button', { type: 'button', class: 'plain', onclick: () => { location.hash = '#more'; } }, 'Set up automatic capture')));
    }
    if (groups.length) out.push(h('h2', {}, 'Card payments'), ...groups.map(captureCard));
    if (bills.length) out.push(h('h2', {}, 'Regular bills not seen yet'), ...bills.map(billCard));
    return out;
  },

  month() {
    const m = view.month;
    const t = monthTotals(state.records, state.ref, m);
    const step = (n) => { const [y, k] = m.split('-').map(Number); view.month = monthOf(localDay(new Date(y, k - 1 + n, 1))); draw(); };
    const top = Math.max(1, ...t.groups.map((g) => g.value));
    const rows = state.records.filter((r) => r.kind !== 'dismiss' && !r.deleted && monthOf(r.date) === m && (!view.find || `${r.payee} ${r.category} ${r.shop || ''} ${r.note || ''}`.toLowerCase().includes(view.find)))
      .sort((a, b) => (a.date === b.date ? (a.created < b.created ? 1 : -1) : a.date < b.date ? 1 : -1));
    const days = new Map();
    for (const r of rows) { if (!days.has(r.date)) days.set(r.date, []); days.get(r.date).push(r); }
    const list = h('div', { id: 'entries' }, [...days].map(([d, rs]) => [h('h3', {}, nice(d, true)), h('ul', { class: 'list' }, rs.map((r) => h('li', {}, h('button', { type: 'button', onclick: () => editEntry(r) },
      h('span', { class: 'who' }, r.payee, h('small', {}, [r.category, r.card].filter(Boolean).join(' · '))), h('span', { class: isMoneyIn(r.flow) ? 'sum in' : 'sum' }, (isMoneyIn(r.flow) ? '+' : '') + rm(r.amount))))))]),
    !rows.length ? h('p', { class: 'empty' }, view.find ? 'No entries match.' : 'No entries this month yet.') : '');
    return [
      h('div', { class: 'monthbar' }, h('button', { type: 'button', class: 'plain', 'aria-label': 'Previous month', onclick: () => step(-1) }, '‹'), h('h1', {}, monthName(m)),
        h('button', { type: 'button', class: 'plain', 'aria-label': 'Next month', disabled: m >= monthOf(localDay()), onclick: () => step(1) }, '›')),
      h('p', { class: 'big' }, rm(t.spent, 0), h('small', {}, 'living costs')),
      h('p', { class: 'muted' }, [`Loans ${rm(t.loans, 0)}`, `Money in ${rm(t.income, 0)}`, t.other ? `Transfers and purchases ${rm(t.other, 0)}` : ''].filter(Boolean).join(' · ')),
      h('div', { class: 'bars' }, t.groups.map((g) => h('div', { class: 'bar' }, h('span', {}, g.name), h('span', { class: 'track' }, h('i', { style: `width:${Math.max(1, (100 * Math.max(0, g.value)) / top)}%` })), h('span', {}, rm(g.value, 0))))),
      h('input', { type: 'search', class: 'find', placeholder: 'Find an entry', value: view.find, 'aria-label': 'Find an entry', oninput: (e) => { view.find = e.target.value.trim().toLowerCase(); $('entries').replaceWith(screens.month().at(-1)); } }),
      list,
    ];
  },

  more() {
    const n = state.records.filter((r) => r.kind !== 'dismiss' && !r.deleted).length;
    const on = S.connected();
    const problem = state.problem ? h('p', { class: 'error' }, state.problem.kind === 'offline' ? 'No connection. Your entries are safe on this phone and will be sent later.' : `${state.problem.message}.`) : '';
    return [h('h1', {}, 'More'),
      h('section', { class: 'card' }, h('h2', {}, 'Connection to your Master'),
        on ? [h('p', {}, state.lastSync ? `Last synced ${dated(dayOf(state.lastSync))}, ${clock(state.lastSync)}.` : 'Connected.', state.dirty.length ? ` ${state.dirty.length} waiting to be sent.` : ' Everything is sent.'), problem,
          h('p', { class: 'muted' }, 'Your entries are scrambled before they leave this phone, so GitHub holds only unreadable text.'),
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'secondary', onclick: async () => { const ok = await S.sync(); toast(ok ? 'Synced' : 'Could not sync'); } }, 'Sync now'),
            h('button', { type: 'button', class: 'plain danger', onclick: () => { if (confirm('Remove both keys from this phone? Entries stay on the phone.')) S.disconnect(); } }, 'Disconnect'))]
          : [h('p', {}, 'Entries are saved on this phone only. Connect once to send them, scrambled, to your private store.'),
            installed() ? h('button', { type: 'button', class: 'primary', onclick: connectSheet }, 'Connect')
              : h('p', { class: 'muted' }, 'To connect, first add Ledger to your Home Screen (Share, then Add to Home Screen) and open it from its icon. Your keys then stay in this app, apart from Safari.')]),
      h('section', { class: 'card' }, h('h2', {}, 'Automatic capture'), h('p', {}, 'The iPhone’s Shortcuts app sends each card payment here for you to confirm. Those notes can be read on GitHub until the app next syncs, then they are deleted.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'secondary', onclick: setupGuide }, 'Show the steps'),
          on ? h('button', { type: 'button', class: 'plain', onclick: async () => { try { await S.sendTest(); await S.sync(); location.hash = '#confirm'; } catch (x) { toast(x.message); } } }, 'Send a test (RM1)') : '')),
      h('section', { class: 'card' }, h('h2', {}, 'Your data'), h('p', {}, `Entries on this phone: ${n}.`, state.ref.through ? ` Last entry in the Master: ${dated(state.ref.through)}.` : ''),
        h('button', { type: 'button', class: 'secondary', onclick: exportCsv }, 'Save a copy (CSV)')),
      h('p', { class: 'muted' }, `Ledger ${VERSION}. Entries dated before ${state.ref.start ? dated(state.ref.start) : 'the start date'} are practice and stay out of the Master.`)];
  },
};

function captureCard(g) {
  const foreign = g.currency && g.currency !== 'MYR';
  const s = suggest(g, state.ref, state.records);
  const twin = lookalike(g, state.records, state.captures);
  const day = dayOf(g.at);
  const from = g.items.map((i) => i.id);
  const refund = g.kind === 'refund';
  const base = { id: newId(), kind: 'entry', from, shop: g.shop || '', source: g.source };
  const cardName = matchCard(g);
  const edit = () => sheet(refund ? 'Confirm refund' : 'Confirm payment', (close) => entryForm({
    start: { amount: foreign || !g.amount ? '' : g.amount.toFixed(2), payee: s.payee, category: s.category, hintCategory: s.category, date: day, card: cardName, dir: refund ? 'in' : 'out',
      note: foreign ? `${g.currency} ${g.amount}` : '' },
    onSave: async (e) => { await S.put({ ...base, ...e }); close(); toast(`Saved: ${e.payee}, ${rm(e.amount)}`); },
    onCancel: close,
  }));
  const quick = async (p) => {
    const flow = p.flow || flowOf(state.ref, p.category);
    const r = { ...base, date: day, payee: p.payee, category: p.category, flow, amount: (isMoneyIn(flow) ? 1 : -1) * g.amount, card: cardName, note: '' };
    await S.put(r);
    toast(`Saved: ${p.payee}, ${rm(g.amount)}`, 'Undo', () => S.put({ ...r, deleted: true }));
  };
  const canQuick = g.amount && !foreign && !refund;
  const ideas = !canQuick ? [] : s.payee ? [s, ...topPayees(state.ref, state.records, { category: s.category, hour: new Date(g.at).getHours(), limit: 4 }).filter((p) => p.payee !== s.payee)].slice(0, 4)
    : s.category ? topPayees(state.ref, state.records, { category: s.category, hour: new Date(g.at).getHours(), limit: 4 }) : [];
  return h('article', { class: 'card cap' },
    h('div', { class: 'head' }, h('div', {}, h('strong', {}, g.shop || (g.kind === 'unclear' ? 'Could not read this one' : 'Card payment')), h('small', {}, `${nice(day)}, ${clock(g.at)}${cardName ? ` · ${cardName}` : ''}`)),
      h('b', {}, !g.amount ? '' : foreign ? `${g.currency} ${g.amount.toLocaleString('en-MY')}` : (refund ? '+' : '') + rm(g.amount))),
    g.kind === 'unclear' || foreign || !g.shop ? h('p', { class: 'raw' }, g.text) : '',
    twin ? h('div', { class: 'twin' }, h('p', {}, `Is this your “${twin.payee}”, ${rm(twin.amount)}, ${nice(twin.date)}?`),
      h('button', { type: 'button', class: 'secondary', onclick: async () => { await S.put({ ...twin, from: [...new Set([...(twin.from || []), ...from])], shop: twin.shop || g.shop || '', card: twin.card || cardName }); toast('Matched to your entry'); } }, 'Yes, the same one')) : '',
    ideas.length ? h('div', { class: 'chips' }, ideas.map((p) => h('button', { type: 'button', onclick: () => quick(p) }, p.payee))) : '',
    h('div', { class: 'row' }, h('button', { type: 'button', class: ideas.length ? 'plain' : 'secondary', onclick: edit }, ideas.length ? 'Something else' : 'Say what it was'),
      h('button', { type: 'button', class: 'plain', onclick: async () => { const r = { id: `DIS-${from[0]}`, kind: 'dismiss', from, date: day }; await S.put(r); toast('Left out', 'Undo', () => S.put({ ...r, deleted: true })); } }, 'Leave out')));
}

function matchCard(g) {
  const c = String(g.card || '').toLowerCase();
  const names = state.ref.cards;
  return names.find((n) => c && n.toLowerCase().includes(c)) || names.find((n) => /\d{4}/.test(n) && c.includes(n.match(/\d{4}/)[0])) ||
    names.find((n) => { const bank = n.toLowerCase().split(' ')[0]; return bank.length > 3 && (c.includes(bank) || String(g.from).toLowerCase().includes(bank)); }) || g.card || '';
}

function billCard(b) {
  const save = async (amount) => {
    const flow = flowOf(state.ref, b.category);
    const r = { id: newId(), kind: 'entry', from: [], bill: b.key, date: b.date, payee: b.match, category: b.category, flow, amount: (isMoneyIn(flow) ? 1 : -1) * amount, card: b.card || '', note: '' };
    await S.put(r);
    toast(`Saved: ${b.bill}, ${rm(amount)}`, 'Undo', () => S.put({ ...r, deleted: true }));
  };
  const edit = () => sheet(b.bill, (close) => entryForm({
    start: { amount: b.amount ? b.amount.toFixed(2) : '', payee: b.match, category: b.category, date: b.date, card: b.card || '' },
    onSave: async (e) => { await S.put({ id: newId(), kind: 'entry', from: [], bill: b.key, ...e }); close(); toast(`Saved: ${b.bill}`); }, onCancel: close,
  }));
  return h('article', { class: 'card cap' },
    h('div', { class: 'head' }, h('div', {}, h('strong', {}, b.bill), h('small', {}, `Usually ${nice(b.date)}`)), h('b', {}, b.amount ? rm(b.amount) : 'Varies')),
    h('div', { class: 'row' }, b.amount ? h('button', { type: 'button', class: 'secondary', onclick: () => save(b.amount) }, 'Paid') : h('button', { type: 'button', class: 'secondary', onclick: edit }, 'Enter amount'),
      b.amount ? h('button', { type: 'button', class: 'plain', onclick: edit }, 'Different amount') : '',
      h('button', { type: 'button', class: 'plain', onclick: async () => { const r = { id: `SKIP-${b.key}`.replace(/\s+/g, '_'), kind: 'dismiss', bill: b.key, from: [], date: b.date }; await S.put(r); toast('Skipped for this month', 'Undo', () => S.put({ ...r, deleted: true })); } }, 'Not this month')));
}

async function exportCsv() {
  const file = new File([toCsv(state.records)], `ledger-${localDay()}.csv`, { type: 'text/csv' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* cancelled */ } return; }
  const a = h('a', { href: URL.createObjectURL(file), download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Keys are only accepted in the Home Screen app, whose storage is its own. In Safari, other sites at the same address could reach them. */
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches || ['localhost', '127.0.0.1'].includes(location.hostname);

/** GitHub's own page for making a key, with everything filled in except which store it opens (GitHub does not allow that part to be filled in). */
const keyPage = (name, rights) => h('a', { href: `https://github.com/settings/personal-access-tokens/new?name=${encodeURIComponent(name)}&target_name=${OWNER}&expires_in=365&${rights}`, target: '_blank', rel: 'noopener noreferrer' }, 'Open GitHub’s key page');
const keySteps = (name, rights) => h('ol', {}, h('li', {}, keyPage(name, rights), '. Sign in if it asks.'),
  h('li', {}, 'Under Repository access choose ', h('b', {}, 'Only select repositories'), ', then ', h('b', {}, REPO), '. Leave the rest as it is.'),
  h('li', {}, 'Tap ', h('b', {}, 'Generate token'), ', then copy the key.'));

/** The key first; then a new recovery code, or the existing one if the store already has it. */
function connectSheet() {
  sheet('Connect', (close) => {
    const box = h('div', { class: 'guide' });
    const step = (kids, button, run) => {
      const err = h('p', { class: 'error', role: 'alert' });
      const go = h('button', { type: 'submit', class: 'primary' }, button);
      box.replaceChildren(h('form', { onsubmit: async (e) => {
        e.preventDefault();
        go.disabled = true;
        try { await run(); } catch (x) { err.textContent = `${x.message}.`; }
        go.disabled = false;
      } }, kids, err, go));
      box.querySelector('input')?.focus();
    };
    const field = (id, label, props) => [h('label', { htmlFor: id }, label), h('input', { id, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, ...props })];
    const finish = async (access, code) => { const ok = await S.connect(access, code); close(); toast(ok ? 'Connected' : 'Connected, but the first sync did not finish'); draw(); };
    step([keySteps('Ledger app', 'contents=write&issues=write'), field('access', 'Paste the key here', { type: 'password', placeholder: 'github_pat_…' })], 'Next', async () => {
      const access = $('access').value.trim();
      if (await S.tryKey(access)) {
        step([h('p', {}, 'Your store already has a recovery code. Type it here.'), field('code', 'Recovery code', { type: 'text', autocapitalize: 'characters' })], 'Connect', () => finish(access, $('code').value));
        return;
      }
      const code = await newCode();
      step([h('p', {}, 'This is your recovery code. Save it in your password manager or on paper now. You need it once on the laptop, and again if you change phones.'),
        h('p', { class: 'code' }, code), h('button', { type: 'button', class: 'secondary small', onclick: () => copyText(code, 'Code') }, 'Copy code'),
        h('p', { class: 'muted' }, 'It is not shown again. Without it nobody can open the stored entries, including you.'),
        field('last', 'Saved it? Type the last 5 characters', { type: 'text', autocapitalize: 'characters' })], 'Connect', async () => {
        if ($('last').value.trim().toUpperCase() !== code.slice(-5)) throw new Error('Those are not the last 5 characters');
        navigator.clipboard?.writeText(' ').catch(() => {}); // do not leave the code or the key there
        await finish(access, code);
      });
    });
    return box;
  });
}
async function copyText(text, what) { try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { toast('Press and hold to copy instead'); } }

function setupGuide() {
  const setup = state.ref.setup || {};
  const copy = (text, what) => h('button', { type: 'button', class: 'secondary small', onclick: () => copyText(text, what) }, `Copy ${what.toLowerCase()}`);
  sheet('Automatic capture', () => h('div', { class: 'guide' },
    h('p', {}, 'Set this up once, in Apple’s Shortcuts app. Do part 1 first, then add whichever of the others you want.'),
    h('h3', {}, 'First, a second key'),
    h('p', {}, 'This one can only leave and remove notes. It cannot open your entries.'), keySteps('Ledger card notes', 'issues=write'),
    h('h3', {}, '1. The sender'),
    h('ol', {}, h('li', {}, 'Make a new shortcut and name it ', h('b', {}, 'Log to Ledger'), '.'),
      h('li', {}, 'Add the action ', h('b', {}, 'Get Contents of URL'), ' and paste this address. ', copy(`${API}/repos/${OWNER}/${REPO}/milestones`, 'Address')),
      h('li', {}, 'Above it, add the action ', h('b', {}, 'Random Number'), ', from 1 to 999999999.'),
      h('li', {}, 'Tap the arrow on Get Contents of URL. Set Method to ', h('b', {}, 'POST'), '.'),
      h('li', {}, 'Under Headers add ', h('b', {}, 'Authorization'), '. For its value type ', h('b', {}, 'Bearer'), ', a space, then paste the ', h('b', {}, 'second'), ' key. Never use the app’s own key here.'),
      h('li', {}, 'Request Body: ', h('b', {}, 'JSON'), '. Add a Text field named ', h('b', {}, 'title'), ' with the ', h('b', {}, 'Random Number'), ', and a Text field named ', h('b', {}, 'description'), ' with the ', h('b', {}, 'Shortcut Input'), '.')),
    h('h3', {}, '2. Apple Pay taps'),
    h('ol', {}, h('li', {}, 'Make another new shortcut. Tap Edit, then Automation, and choose ', h('b', {}, 'Transaction'), ' (it may be called Wallet). Tick your cards.'),
      h('li', {}, 'Add a ', h('b', {}, 'Text'), ' action and paste this. ', copy('wallet\namount: \nshop: \ncard: ', 'Text')),
      h('li', {}, 'After each colon insert the matching part of Shortcut Input: ', h('b', {}, 'Amount'), ', ', h('b', {}, 'Merchant'), ', ', h('b', {}, 'Card or Pass'), '.'),
      h('li', {}, 'Add ', h('b', {}, 'Run Shortcut'), ', choose Log to Ledger, and give it the Text.'),
      h('li', {}, 'Set it to run without asking, and allow it to run when the phone is locked.')),
    (setup.emails || []).map((m, i) => [h('h3', {}, `${3 + i}. ${m.name} emails`),
      h('p', {}, 'This needs the account that receives them in Apple’s Mail app.'),
      h('ol', {}, h('li', {}, 'New shortcut, Automation, ', h('b', {}, 'Email'), '. Sender: ', copy(m.sender, 'Sender')),
        h('li', {}, 'Text action: ', copy(`email ${m.tag}\n`, 'Text'), ' then insert Shortcut Input on the second line.'), h('li', {}, 'Run Shortcut: Log to Ledger, with the Text.'))]),
    (setup.apps || ['Bank']).map((name, i) => [h('h3', {}, `${3 + (setup.emails || []).length + i}. ${name} app alerts`),
      h('ol', {}, h('li', {}, 'New shortcut, Automation, ', h('b', {}, 'Notification'), '. Choose the app, and filter for the text ', h('b', {}, 'RM'), '.'),
        h('li', {}, 'Text action: ', copy(`note ${name}\n`, 'Text'), ' then insert the notification’s text on the second line.'), h('li', {}, 'Run Shortcut: Log to Ledger, with the Text.'))]),
    h('p', { class: 'muted' }, 'Sign-in codes are never needed. If one slips through, the app hides it. The same purchase reported twice is shown once.')));
}

// ------------------------------------------------------------------ frame
const view = { tab: 'add', month: monthOf(localDay()), find: '' };
function draw() {
  shownRef = state.ref;
  $('app').replaceChildren(...screens[view.tab]());
  frame();
}
function frame() {
  const n = waiting(state.captures, state.records).length + billsDue(state.ref, state.records, state.captures).length;
  for (const a of document.querySelectorAll('nav a')) a.setAttribute('aria-current', a.dataset.tab === view.tab ? 'page' : 'false');
  const b = $('badge');
  b.hidden = !n;
  b.textContent = n > 99 ? '99+' : n;
  const s = $('sync');
  const left = state.dirty.length;
  s.className = !S.connected() ? 'off' : state.status;
  s.textContent = !S.connected() ? 'On this phone only' : state.status === 'syncing' ? 'Syncing' : state.status === 'problem' ? 'Needs attention' : left ? `${left} to send` : 'Synced';
  if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}
function route() {
  const t = location.hash.slice(1);
  view.tab = screens[t] ? t : 'add';
  draw();
  scrollTo(0, 0);
}
// A sync must not wipe what is being typed or searched for.
let shownRef = null;
S.onChange(() => {
  const typing = view.tab === 'add' ? $('f-amount')?.value || $('f-payee')?.value || state.ref === shownRef
    : view.tab === 'month' ? document.activeElement?.type === 'search' : false;
  if (typing) frame(); else draw();
});
addEventListener('hashchange', route);
addEventListener('online', () => S.sync());
document.addEventListener('visibilitychange', () => { if (!document.hidden) S.sync(); });

export async function start() {
  if (window.top !== window.self) return; // never run inside another site's page
  await S.open();
  route();
  S.sync();
  if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (!document.documentElement.dataset.manual) start();
