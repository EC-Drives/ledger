# Ledger

A small expense recorder for the iPhone Home Screen. Record a payment in a few seconds, confirm card payments that arrive by themselves, and see the month at a glance.

- Works offline. Entries are kept on the phone.
- This repository holds the app only, and no personal data. The app has no network code and its security policy allows no other server, so entries leave the phone only when the owner sends a file.

## Use

Open the site in Safari, tap Share, then **Add to Home Screen**, and open it from the Home Screen icon.

- **More > Send to laptop** makes one file holding every entry and opens the share sheet. Save it to the folder the laptop reads, or email it to yourself when away. **How to send** lists the steps.
- **More > Load lists from laptop** brings in payees, categories, bills and cards.
- **Load card payments** reads the text file that the iPhone's Shortcuts app adds to. **Show the steps** explains how to set that up.
- To move to a new phone, load the newest `ledger-phone-….json` file there.

## How it fits together

| Part | What it does |
|---|---|
| `js/parse.js` | Reads a card tap, bank email or app alert, and the payments file. Add new wordings here. |
| `js/logic.js` | Matching, suggestions, bills due, totals, the file formats. No screen code. |
| `js/store.js` | On-device storage, and taking files in and out. |
| `js/app.js` | The screens. |

The payments file has a line `=== <date and time>` before each payment.

## Changing it

Run `python tools/serve.py`, then open:
- `http://localhost:8774/test/` for the checks
- `http://localhost:8774/test/demo.html?fresh` for the app with invented data

After a change, raise the version in both `js/config.js` and `sw.js`, or phones will keep the old copy.
