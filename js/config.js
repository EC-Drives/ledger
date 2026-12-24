// Where the app keeps its data. The data repository is private; this app's own code is public and holds no personal data.
export const VERSION = '1.0.0';
export const API = 'https://api.github.com';
export const OWNER = 'EC-Drives';
export const REPO = 'ledger-data';
export const INBOX = 1; // the issue whose comments are the captures from the iPhone

// Used until the private list has been downloaded.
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
