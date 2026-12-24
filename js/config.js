// Where the app keeps its data. That repository is private, and everything the app puts there is scrambled first. This code is public and holds no personal data.
export const VERSION = '1.2.2';
export const API = 'https://api.github.com';
export const OWNER = 'EC-Drives';
export const REPO = 'ledger-data';

// Used until the lists from the laptop have arrived.
export const STARTER = {
  v: 1,
  start: '',
  payees: [],
  bills: [],
  cards: ['Card', 'Cash', 'Bank transfer'],
  categories: [
    ['Dining and takeaway', 'Food'], ['Groceries', 'Food'], ['Fuel', 'Transport'], ['Tolls and parking', 'Transport'], ['Taxi and ride hailing', 'Transport'],
    ['Healthcare', 'Health'], ['Clothing and footwear', 'Shopping'], ['Electronics and appliances', 'Shopping'], ['Travel and holidays', 'Fun and travel'], ['To be sorted', 'Other'],
  ].map(([category, group]) => ({ category, group, flow: 'Living expense' })).concat([{ category: 'Other income', group: 'Money in', flow: 'Income' }]),
};
