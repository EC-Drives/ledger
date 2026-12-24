// Open test/ in a browser on the laptop. All data here is invented.
import { money, parseCapture, readPayments } from '../js/parse.js';
import * as L from '../js/logic.js';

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
const rec = (o) => ({ id: 'A', kind: 'entry', date: '2027-01-05', payee: 'lunch with kids', category: 'Dining and takeaway', flow: 'Living expense', amount: -88, from: [], updated: '2027-01-05T05:00:00Z', created: '2027-01-05T05:00:00Z', ...o });
eq('waiting', L.waiting([w88, n], []).length, 1);
eq('handled', L.waiting([w88, n], [rec({ from: [4] })]).length, 0);
eq('undo brings it back', L.waiting([w88, n], [rec({ from: [4], deleted: true })]).length, 1);
eq('typed entry offered as match', L.lookalike(L.waiting([w88], [])[0], [rec()]).id, 'A');
eq('different amount not matched', L.lookalike(L.waiting([w88], [])[0], [rec({ amount: -60 })]), null);
const ref = {
  start: '2027-01-01', cards: ['Example Mastercard', 'Cash'],
  categories: [{ category: 'Dining and takeaway', group: 'Food', flow: 'Living expense' }, { category: 'Groceries', group: 'Food', flow: 'Living expense' }, { category: 'Vehicle instalments', group: 'Loans', flow: 'Debt repayment' }, { category: 'Other income', group: 'Money in', flow: 'Income' }],
  payees: [{ payee: 'groceries', category: 'Groceries', flow: 'Living expense', times: 9 }, { payee: 'dinner with wife', category: 'Dining and takeaway', flow: 'Living expense', times: 30 }, { payee: 'lunch', category: 'Dining and takeaway', flow: 'Living expense', times: 10 }],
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
eq('dinner offered at night', L.topPayees(ref, [], { category: 'Dining and takeaway', hour: 20 })[0].payee, 'dinner with wife');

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

// Files: payments written by Shortcuts, the file for the laptop, and what a picked file is
const pay = '=== 2027-01-05T12:30:00+08:00\nwallet\namount: RM23.40\nshop: SAMPLE GROCER\ncard: Example\n=== 2027-01-05T12:31:00+08:00\r\nnote Example\r\nYou spent RM88.00 at RESTORAN ABC on 05 Jan 2027 with your card ending 1111.\r\n';
const got = readPayments(pay);
eq('payments file read', got.map((x) => [x.at, x.kind, x.amount, x.shop]), [['2027-01-05T04:30:00.000Z', 'spend', 23.4, 'SAMPLE GROCER'], ['2027-01-05T04:31:00.000Z', 'spend', 88, 'RESTORAN ABC']]);
eq('same file, same ids', readPayments(pay).map((x) => x.id), got.map((x) => x.id));
eq('longer file keeps the old ids', readPayments(`${pay}=== 2027-01-06T08:00:00+08:00\nwallet\namount: RM5\nshop: X\ncard: Y`).slice(0, 2).map((x) => x.id), got.map((x) => x.id));
eq('two identical taps in one minute stay two', new Set(readPayments(`${pay}${pay}`).map((x) => x.id)).size, 4);
eq('unreadable date still kept', readPayments('=== some day\nwallet\namount: RM5\nshop: X\ncard: Y', new Date(T))[0].at, '2027-01-05T04:30:00.000Z');
eq('date in words', readPayments('=== 5 Jan 2027 at 12:30\nwallet\namount: RM5\nshop: X\ncard: Y')[0].at.slice(0, 7), '2027-01');
eq('code in the file hidden', readPayments('=== 2027-01-05T12:30:00+08:00\nnote Second\nYour TAC is 123456 for RM500.00')[0].text, '(a security message, not kept)');
eq('empty file', readPayments('').length, 0);
eq('entry without text skipped', readPayments('=== 2027-01-05T12:30:00+08:00\n').length, 0);
const p = L.packet([rec({ note: 'café 陈' })], '9.9.9', new Date(2027, 0, 5, 7, 8, 9));
eq('file name', p.name, 'ledger-phone-2027-01-05-070809.json');
eq('file comes back whole', [L.readFile(p.text).kind, L.readFile(p.text).records[0].note], ['entries', 'café 陈']);
eq('lists recognised', L.readFile(JSON.stringify({ kind: 'ledger-lists', ...ref })).kind, 'lists');
eq('broken lists refused', L.readFile('{"kind":"ledger-lists"}').kind, 'other');
eq('broken entries refused', L.readFile('{"kind":"ledger-phone","records":[{"id":"A"}]}').kind, 'other');
eq('plain text', L.readFile(pay).kind, 'other');

const bad = out.filter((x) => !x.ok);
document.title = bad.length ? `${bad.length} FAILED` : `All ${out.length} passed`;
document.body.innerHTML = `<h1>${document.title}</h1><pre></pre>`;
document.querySelector('pre').textContent = bad.map((b) => `${b.name}\n  got  ${b.got}\n  want ${b.want}`).join('\n\n');
