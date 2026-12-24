// The real app running on invented data. Everything typed here stays in this browser and goes nowhere.
import * as S from '../js/store.js';
import { localDay, addDays } from '../js/logic.js';
const day = localDay();
const ref = {
  v: 1, kind: 'ledger-lists', start: `${day.slice(0, 7)}-01`, through: day, cards: ['Example Mastercard', 'Second Visa 2222', 'Example card 9999', "Touch 'n Go", 'Cash', 'Bank transfer'],
  categories: [['Dining and takeaway', 'Food'], ['Groceries', 'Food'], ['Fuel', 'Transport'], ['Tolls and parking', 'Transport'], ['Healthcare', 'Health'], ['Software and cloud subscriptions', 'Subscriptions'], ['To be sorted', 'Fees, tax and interest']]
    .map(([category, group]) => ({ category, group, flow: 'Living expense' })).concat([{ category: 'Vehicle instalments', group: 'Loans', flow: 'Debt repayment' }, { category: 'Other income', group: 'Money in', flow: 'Income' }, { category: 'Other refund', group: 'Money in', flow: 'Refund' }]),
  payees: [['parking', 'Tolls and parking', 160], ['toll', 'Tolls and parking', 130], ['breakfast', 'Dining and takeaway', 69], ['lunch', 'Dining and takeaway', 58], ['dinner', 'Dining and takeaway', 50], ['coffee', 'Dining and takeaway', 45], ['groceries', 'Groceries', 40], ['petrol', 'Fuel', 38], ['clinic', 'Healthcare', 6], ['iCloud', 'Software and cloud subscriptions', 12]]
    .map(([payee, category, times]) => ({ payee, category, flow: 'Living expense', times })),
  bills: [{ bill: 'Car instalment', match: 'car instalment', amount: 900, day: 1, category: 'Vehicle instalments' }, { bill: 'Cloud storage', match: 'iCloud', amount: null, day: 2, category: 'Software and cloud subscriptions', card: 'Example card 9999' }],
};
const ago = (min) => new Date(Date.now() - min * 60e3).toISOString();
const note = (min, text) => `=== ${ago(min)}\n${text}\n`;
const payments = note(400, 'wallet\namount: RM86.40\nshop: SAMPLE GROCER\ncard: Example Mastercard')
  + note(399, 'note Example\nYou spent RM86.40 at SAMPLE GROCER with your card ending 1111.')
  + note(90, 'wallet\namount: RM42.00\nshop: RESTORAN CONTOH\ncard: Second Visa')
  + note(60, 'email BANK\nRM0 BANK: Your card ending 9999 has been debited with USD12.00 at EXAMPLE SOFTWARE. Please call us')
  + note(30, 'note Second\nCard used today')
  + note(20, 'note Second\nYour TAC is 123456 for RM500.00');
window.demo = { S, addDays, day, ref, payments };
const app = await import('../js/app.js');
if (location.search.includes('fresh')) await new Promise((ok) => { const r = indexedDB.deleteDatabase('ec-ledger'); r.onsuccess = r.onerror = r.onblocked = ok; });
await app.start();
if (location.search.includes('fresh')) { await S.takeIn(JSON.stringify(ref)); await S.takeIn(payments); }
