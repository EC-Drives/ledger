// This code is public and holds no personal data. Entries stay on the phone until the owner sends a file to the laptop.
export const VERSION = '1.1.1';

// Used until the lists from the laptop have been loaded.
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
