# Ledger

A small expense recorder for the iPhone Home Screen. Record a payment in a few seconds, confirm card payments that arrive by themselves, and see the month at a glance.

- Works offline. Entries are kept on the phone and sent when there is a connection.
- This repository holds the app only. Entries live in a separate **private** repository, reached with a key that the owner pastes into the app once.
- No tracking and no other servers: the app talks to `api.github.com` and nothing else.

## Use

Open the site in Safari, tap Share, then **Add to Home Screen**. Open it from the Home Screen icon and go to **More** to connect it.

The key is a GitHub fine-grained token limited to the one private repository, with *Contents* and *Issues* set to read and write.

## How it fits together

| Part | What it does |
|---|---|
| `js/parse.js` | Reads a card tap, bank email or app alert. Add new wordings here. |
| `js/logic.js` | Matching, suggestions, bills due, totals. No screen or network code. |
| `js/github.js` | The only network code. |
| `js/store.js` | On-device storage and sync. |
| `js/app.js` | The screens. |
| `js/config.js` | Which private repository to use. |

In the private repository: `phone/YYYY-MM.json` holds entries, `ref/app.json` holds the lists (categories, payees, bills, cards), and comments on issue 1 are the incoming captures.

## Changing it

Run `python tools/serve.py`, then open:
- `http://localhost:8774/test/` for the checks
- `http://localhost:8774/test/demo.html?fresh` for the app with invented data

After a change, raise the version in both `js/config.js` and `sw.js`, or phones will keep the old copy.
