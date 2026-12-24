// Open test/ in a browser on the laptop. All data here is invented.
import { money, parseCapture } from '../js/parse.js';
import * as L from '../js/logic.js';
import * as V from '../js/vault.js';
import * as S from '../js/store.js';
import { fakeGitHub } from './fake-github.js';

const out = [];
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); out.push({ name, ok: a === b, got: a, want: b }); };
const T = '2027-01-05T04:30:00Z'; // 12:30 in Kuala Lumpur
const cap = (id, body, at = T) => parseCapture({ id, body, created_at: at });

// Amounts
eq('RM amount', money('RM12.50'), { amount: 12.5, currency: 'MYR' });
eq('thousands', money('MYR 1,234.05'), { amount: 1234.05, currency: 'MYR' });
eq('plain number is ringgit', money('18.9'), { amount: 18.9, currency: 'MYR' });
eq('foreign', money('US$20.00'), { amount: 20, currency: 'USD' });
eq('code after', money('45.00 SGD'), { amount: 45, currency: 'SGD' });
eq('no amount', money('hello 1234'), null);
eq('RM0 prefix is skipped as zero', money('RM0'), null);

// Captures
const w = cap(1, 'wallet\namount: RM23.40\nshop: SAMPLE GROCER\ncard: Example Mastercard');
eq('wallet tap', [w.kind, w.amount, w.shop, w.card], ['spend', 23.4, 'SAMPLE GROCER', 'Example Mastercard']);
const e = cap(2, 'email BANK\nRM0 BANK: Your card ending 9999 has been debited with MYR44.90 at APPLE_COM/BILL. Please call us if you did not');
eq('bank email', [e.kind, e.amount, e.currency, e.shop, e.card], ['spend', 44.9, 'MYR', 'APPLE_COM/BILL', '9999']);
const e2 = cap(3, 'email BANK\nRM0 BANK: Your card ending 9999 has been debited with IDR250000.00 at HOTEL X. Please call us');
eq('bank email, foreign', [e2.amount, e2.currency], [250000, 'IDR']);
const n = cap(4, 'note Example\nYou spent RM88.00 at RESTORAN ABC on 05 Jan 2027 with your card ending 1111.');
eq('bank note', [n.kind, n.amount, n.shop, n.card, n.from], ['spend', 88, 'RESTORAN ABC', '1111', 'Example']);
eq('code hidden', [cap(5, 'note Second\nYour TAC is 123456 for RM500.00').kind, cap(5, 'note Second\nYour TAC is 123456 for RM500.00').text], ['ignore', '(a security message, not kept)']);
eq('declined ignored', cap(6, 'note Example\nTransaction of RM10.00 declined').kind, 'ignore');
eq('refund', cap(7, 'note Example\nRefund of RM30.00 at UNIQLO').kind, 'refund');
eq('unreadable kept', cap(8, 'note Example\nCard used today').kind, 'unclear');
eq('empty wallet amount is unclear', cap(9, 'wallet\namount: \nshop: X\ncard: Y').kind, 'unclear');

// Same purchase twice
const w88 = cap(10, 'wallet\namount: RM88.00\nshop: Restoran ABC\ncard: Example', '2027-01-05T04:29:00Z');
eq('tap and bank note join', L.groupCaptures([w88, n]).length, 1);
eq('two real taps stay apart', L.groupCaptures([w88, { ...w88, id: 11, at: '2027-01-05T04:35:00Z' }]).length, 2);
eq('an hour apart stays apart', L.groupCaptures([w88, { ...n, at: '2027-01-05T05:40:00Z' }]).length, 2);

// Waiting, matching, learning
const rec = (o) => ({ id: 'A', kind: 'entry', date: '2027-01-05', payee: 'lunch with Alex', category: 'Dining and takeaway', flow: 'Living expense', amount: -88, from: [], updated: '2027-01-05T05:00:00Z', created: '2027-01-05T05:00:00Z', ...o });
eq('waiting', L.waiting([w88, n], []).length, 1);
eq('handled', L.waiting([w88, n], [rec({ from: [4] })]).length, 0);
eq('undo brings it back', L.waiting([w88, n], [rec({ from: [4], deleted: true })]).length, 1);
eq('typed entry offered as match', L.lookalike(L.waiting([w88], [])[0], [rec()]).id, 'A');
eq('different amount not matched', L.lookalike(L.waiting([w88], [])[0], [rec({ amount: -60 })]), null);
const ref = {
  start: '2027-01-01', cards: ['Example Mastercard', 'Cash'],
  categories: [{ category: 'Dining and takeaway', group: 'Food', flow: 'Living expense' }, { category: 'Groceries', group: 'Food', flow: 'Living expense' }, { category: 'Vehicle instalments', group: 'Loans', flow: 'Debt repayment' }, { category: 'Other income', group: 'Money in', flow: 'Income' }],
  payees: [{ payee: 'groceries', category: 'Groceries', flow: 'Living expense', times: 9 }, { payee: 'dinner with Sam', category: 'Dining and takeaway', flow: 'Living expense', times: 30 }, { payee: 'lunch', category: 'Dining and takeaway', flow: 'Living expense', times: 10 }],
  bills: [{ bill: 'Car', match: 'car inst', amount: 900, day: 3, category: 'Vehicle instalments' }, { bill: 'Late', match: 'late', amount: 5, day: 31, category: 'Groceries' }],
};
eq('category from shop', L.suggest(L.waiting([w], [])[0], ref, []).category, 'Groceries');
eq('learnt from last time', L.suggest({ shop: 'Sample Grocer 0123', at: T }, ref, [rec({ shop: 'SAMPLE GROCER', payee: 'fruits', category: 'Groceries' })]).payee, 'fruits');
const apple = (id, amount) => L.waiting([cap(id, `email BANK\nRM0 BANK: Your card ending 9999 has been debited with MYR${amount} at APPLE_COM/BILL. Please call us`)], [])[0];
const ref2 = { ...ref, bills: [{ bill: 'Music', match: 'music sub', amount: 27.9, day: 4, category: 'Groceries' }] };
const cloud = rec({ id: 'Z', shop: 'APPLE_COM/BILL', payee: 'cloud sub', amount: -44.9 });
eq('same shop, bill amount decides', L.suggest(apple(20, '27.90'), ref2, [cloud]).payee, 'music sub');
eq('same shop, last amount decides', L.suggest(apple(21, '44.90'), ref2, [cloud]).payee, 'cloud sub');
const late = { ...n, id: 30, at: '2027-01-05T09:00:00Z' };
eq('late bank note matched to a confirmed tap', L.lookalike(L.waiting([w88, late], [rec({ from: [10] })])[0], [rec({ from: [10] })], [w88, late]).id, 'A');
eq('second tap is not matched to the first', L.lookalike({ ...w88, items: [w88] }, [rec({ from: [10] })], [w88]), null);
eq('lunch offered at noon', L.topPayees(ref, [], { category: 'Dining and takeaway', hour: 12 })[0].payee, 'lunch');
eq('dinner offered at night', L.topPayees(ref, [], { category: 'Dining and takeaway', hour: 20 })[0].payee, 'dinner with Sam');

// Bills
eq('bill due', L.billsDue(ref, [], [], '2027-01-05').map((b) => b.bill), ['Car']);
eq('bill paid', L.billsDue(ref, [rec({ payee: 'car inst', amount: -900 })], [], '2027-01-05').length, 0);
eq('bill paid under another name', L.billsDue(ref, [rec({ payee: 'x', category: 'Vehicle instalments', amount: -900 })], [], '2027-01-05').length, 0);
eq('day 31 in February', L.billsDue(ref, [], [], '2027-02-28').map((b) => b.date), ['2027-02-03', '2027-02-28']);
eq('nothing before the start', L.billsDue(ref, [], [], '2026-12-31').length, 0);
eq('bill skipped', L.billsDue(ref, [{ id: 'S', kind: 'dismiss', bill: 'Car|2027-01', date: '2027-01-03', updated: 'x' }], [], '2027-01-05').length, 0);

// Totals and merging
const rows = [rec(), rec({ id: 'B', amount: 20, category: 'Other income', flow: 'Income' }), rec({ id: 'C', amount: -900, category: 'Vehicle instalments', flow: 'Debt repayment' }), rec({ id: 'D', amount: -0.1 }), rec({ id: 'E', amount: -0.2 }), rec({ id: 'F', deleted: true })];
const t = L.monthTotals(rows, ref, '2027-01');
eq('totals', [t.spent, t.loans, t.income, t.groups], [88.3, 900, 20, [{ name: 'Food', value: 88.3 }]]);
eq('newest wins', L.merge([rec({ note: 'old' })], [rec({ note: 'new', updated: '2027-01-06T00:00:00Z' })])[0].note, 'new');
eq('csv quoting', L.toCsv([rec({ note: 'a, "b"' })]).split('\r\n')[1].endsWith('"a, ""b"""'), true);
eq('local day', L.addDays('2027-02-28', 1), '2027-03-01');

eq('csv cannot carry a formula', L.toCsv([rec({ payee: '=1+1', amount: -5 })]).split('\r\n')[1].split(',').slice(2, 6).join(), "'=1+1,Living expense,Dining and takeaway,-5");
const old = (o) => ({ id: 1, at: '2026-10-01T00:00:00Z', kind: 'spend', ...o });
eq('finished notes are dropped after 60 days', L.trimCaptures([old({ id: 1 }), old({ id: 2 }), old({ id: 3, kind: 'ignore' }), old({ id: 4, at: T })], [rec({ from: [1, 4] })], '2027-01-05').map((c) => c.id), [2, 4]);

// Scrambling. The code and the box below were made by the laptop's program, so this also proves the two agree.
const CODE = '01234-56789-ABCDE-FGHJK-MNPQR-S6Z86';
const box = { v: 2, iv: 'AAECAwQFBgcICQoL', data: 'v0ns2quIjc/PsO7gbOZg2vizN/ZVSXBhtJm2DZMbkWpbUq7hOn5aEaq53A==' };
const fails = (p) => p.then(() => 'no error', (x) => x.kind);
const k = await V.keyFrom(CODE);
eq('opens what the laptop sealed', await V.unseal(k, 'phone/2027-01.json', box), { a: 'café 陈', n: -12.5 });
eq('seals as the laptop does', await V.seal(k, 'phone/2027-01.json', { a: 'café 陈', n: -12.5 }, Uint8Array.from({ length: 12 }, (_, i) => i)), box);
eq('typed loosely, O for 0 and l for 1', await V.unseal(await V.keyFrom(' o l234 56789abcde fghjk-mnpqr s6z86'), 'phone/2027-01.json', box).then((x) => x.n), -12.5);
eq('mistyped code', await fails(V.keyFrom(CODE.replace('A', 'B'))), 'code');
eq('short code', await fails(V.keyFrom('ABC')), 'code');
eq('another code opens nothing', await fails(V.unseal(await V.keyFrom(await V.newCode()), 'phone/2027-01.json', box)), 'code');
eq('a file under another name is refused', await fails(V.unseal(k, 'phone/2027-02.json', box)), 'code');
eq('a changed file is refused', await fails(V.unseal(k, 'phone/2027-01.json', { ...box, data: `w${box.data.slice(1)}` })), 'code');
eq('a readable file is refused', await fails(V.unseal(k, 'phone/2027-01.json', { records: [] })), 'code');
eq('the key cannot be taken out', await crypto.subtle.exportKey('raw', k).catch(() => 'refused'), 'refused');
const codes = new Set(await Promise.all(Array.from({ length: 200 }, V.newCode)));
eq('new codes are all different and well formed', [codes.size, [...codes].every((c) => /^([0-9A-HJKMNP-TV-Z]{5}-){5}[0-9A-HJKMNP-TV-Z]{5}$/.test(c))], [200, true]);
eq('same text never looks the same twice', (await V.seal(k, 'x', 1)).data !== (await V.seal(k, 'x', 1)).data, true);

// A phone, the pretend GitHub, and a second phone
await new Promise((ok) => { const r = indexedDB.deleteDatabase('ledger-test'); r.onsuccess = r.onerror = r.onblocked = ok; });
const gh = fakeGitHub();
S.useFetcher(gh.fetch);
S.useDatabase('ledger-test');
const PAT = 'github_pat_good';
const stored = () => [...gh.state.store.values()].map((f) => f.text).join('\n');
await S.open();
await S.put(rec({ id: 'APP-1', payee: 'SECRETLUNCH' }));
eq('nothing is sent before connecting', [await S.sync(), gh.state.calls.length], [false, 0]);
eq('wrong kind of key', await fails(S.tryKey('ghp_abc')), 'key');
eq('key GitHub refuses', await fails(S.tryKey('github_pat_bad')), 'key');
gh.state.isPrivate = false;
eq('public store refused', [await fails(S.tryKey(PAT)), await fails(S.connect(PAT, CODE)), gh.state.store.size], ['other', 'other', 0]);
gh.state.isPrivate = true;
eq('empty store asks for a new code', await S.tryKey(PAT), false);
gh.addNote('wallet\namount: RM23.40\nshop: SECRETSHOP\ncard: Example');
eq('connects', [await S.connect(PAT, CODE), S.state.status, S.state.dirty], [true, 'ok', []]);
eq('files in the store', [...gh.state.store.keys()].sort(), ['notes/all.json', 'phone/2027-01.json', 'vault.json']);
eq('nothing readable in the store', /SECRET|lunch|88|github_pat|Dining/i.test(stored()), false);
eq('card note collected, then deleted', [S.state.captures.map((c) => c.shop), gh.state.list.length], [['SECRETSHOP'], 0]);
eq('keys are not kept in the open', /github_pat|01234|56789/.test(JSON.stringify(S.state)), false);
const jan = 'phone/2027-01.json';
const older = gh.state.store.get(jan);
await S.put(rec({ id: 'APP-1', payee: 'SECRETLUNCH', amount: -900 }));
await S.sync();
gh.state.store.set(jan, { ...older, sha: 'rolled-back' });
await S.sync();
eq('an older file put back is mended', (await V.unseal(k, jan, JSON.parse(gh.state.store.get(jan).text))).records.map((r) => r.amount), [-900]);
gh.state.store.delete(jan);
await S.sync();
eq('a deleted file is sent again', (await V.unseal(k, jan, JSON.parse(gh.state.store.get(jan).text))).records.length, 1);
eq('oversized notes are cut', ((c) => [c.shop.length, c.card.length, c.text.length, c.from.length])(parseCapture({ id: 1, body: `wallet ${'w'.repeat(999)}\namount: RM1\nshop: ${'s'.repeat(999)}\ncard: ${'c'.repeat(999)}\n${'x'.repeat(60000)}`, created_at: T })), [120, 80, 400, 60]);
eq('hidden characters are dropped from a note', parseCapture({ id: 1, body: 'wallet\namount: RM1\nshop: \u0085=A\u200bB', created_at: T }).shop, '=A B');
eq('store with a code asks for it', await S.tryKey(PAT), true);
for (let i = 0; i < 205; i++) gh.addNote(`wallet\namount: RM${i + 1}.00\nshop: S${i}\ncard: C`);
await S.sync();
eq('every page of notes is read and cleared', [S.state.captures.length, gh.state.list.length], [206, 0]);
gh.state.isPrivate = false;
await S.put(rec({ id: 'APP-2' }));
eq('stops if the store becomes public', [await S.sync(), S.state.status, S.state.dirty], [false, 'problem', ['APP-2']]);
gh.state.isPrivate = true;
gh.state.offline = true;
eq('offline keeps entries waiting', [await S.sync(), S.state.status, S.state.dirty], [false, 'offline', ['APP-2']]);
gh.state.offline = false;
eq('sent when back', [await S.sync(), S.state.dirty], [true, []]);
const month = gh.state.store.get('phone/2027-01.json');
const theirs = await V.unseal(k, 'phone/2027-01.json', JSON.parse(month.text));
gh.state.store.set('phone/2027-01.json', { text: JSON.stringify(await V.seal(k, 'phone/2027-01.json', { records: [...theirs.records, rec({ id: 'APP-9' })] })), sha: 'other' });
await S.put(rec({ id: 'APP-3' }));
await S.sync();
eq('another phone’s entry is kept', S.state.records.map((r) => r.id).sort(), ['APP-1', 'APP-2', 'APP-3', 'APP-9']);
gh.state.store.set('phone/2027-01.json', { text: '{"records":[]}', sha: 'planted' });
await S.put(rec({ id: 'APP-4' }));
eq('a planted file stops the sync and is not overwritten', [await S.sync(), S.state.problem.kind, S.state.records.length, gh.state.store.get('phone/2027-01.json').sha], [false, 'code', 5, 'planted']);
gh.state.store.delete('phone/2027-01.json');
S.state.files = {};
await S.disconnect();
eq('disconnect forgets both keys', [S.state.vault, S.state.access, S.connected(), S.state.records.length], [null, null, false, 5]);
eq('wrong code on a new phone', await fails(S.connect(PAT, await V.newCode())), 'code');
eq('still not connected', S.connected(), false);
await S.connect(PAT, CODE);
Object.assign(S.state, { records: [], captures: [], dirty: [], files: {} });
await S.sync();
eq('a new phone with the code gets everything back', [S.state.records.length, S.state.captures.length], [5, 206]);
eq('only this store is ever contacted', gh.state.calls.every((c) => / \/repos\/EC-Drives\/ledger-data(\/|$)/.test(c)), true);
await S.disconnect();
await new Promise((ok) => setTimeout(ok, 1700)); // let any waiting sync run out
indexedDB.deleteDatabase('ledger-test');

const bad = out.filter((x) => !x.ok);
document.title = bad.length ? `${bad.length} FAILED` : `All ${out.length} passed`;
document.body.innerHTML = `<h1>${document.title}</h1><pre></pre>`;
document.querySelector('pre').textContent = bad.map((b) => `${b.name}\n  got  ${b.got}\n  want ${b.want}`).join('\n\n');
