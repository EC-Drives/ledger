# Ledger

A small expense recorder for the iPhone Home Screen. Record a payment in a few seconds, confirm card payments that arrive by themselves, and see the month at a glance.

- Works offline. Entries are kept on the phone.
- Entries sync with a separate private repository. They are scrambled on the phone first (AES-256-GCM), so GitHub stores only unreadable text.
- This repository holds the app only, and no personal data.

## Use

Open the site in Safari, tap Share, then **Add to Home Screen**, and open it from the Home Screen icon. Then **More > Connect**: paste a GitHub key, and save the recovery code it shows.

| Key | Made at GitHub, Settings, Developer settings, Fine-grained tokens | Allowed to |
|---|---|---|
| App | Only the `ledger-data` repository | Contents: read and write. Issues: read and write |
| Card notes | Only the `ledger-data` repository | Issues: read and write |

## How it fits together

| Part | What it does |
|---|---|
| `js/vault.js` | The recovery code and the scrambling. The laptop's program matches it exactly. |
| `js/github.js` | The only code that uses the network. |
| `js/store.js` | On-device storage, connecting and syncing. |
| `js/parse.js` | Reads a card tap, bank email or app alert. Add new wordings here. |
| `js/logic.js` | Matching, suggestions, bills due, totals. No screen code. |
| `js/app.js` | The screens. |

## Security

- The private repository holds `vault.json` (proves a code is right), `ref/app.json` (lists from the laptop), `phone/<month>.json` (entries) and `notes/all.json` (card notes). All are scrambled, each tied to its own file name, so a changed, swapped or planted file is refused.
- Card notes arrive readable, as milestones, because Shortcuts cannot scramble them. The app stores them scrambled and deletes the readable copy at the next sync. Milestones are used because GitHub copies issue comments into its activity feed, where they outlive deletion.
- The app refuses a store that is not private, a key that is not fine-grained, and connecting outside the Home Screen app.
- `index.html` lets the app contact only the `ledger-data` address and run only its own scripts.
- On the phone the encryption key cannot be exported, and the GitHub key is stored scrambled with it. The recovery code is never stored.
- What this does not stop: someone who controls the GitHub account could publish a changed app that reads entries on the phone. The laptop compares the published app with its own copy before every sync, and two-factor sign-in is the main defence.

## Changing it

Run `python tools/serve.py`, then open:
- `http://localhost:8774/test/` for the checks
- `http://localhost:8774/test/demo.html?fresh` for the app with invented data

After a change, raise the version in both `js/config.js` and `sw.js`, or phones will keep the old copy.
