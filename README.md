# google-wallet-export

**Keep every card transaction Google Wallet shows you, as plain files you own.**

> [!IMPORTANT]
> Google Wallet is a trademark of Google LLC. This project is an independent, open-source tool and is not affiliated with, endorsed by, or sponsored by Google.

Google Wallet can link your credit cards through Plaid and list their recent transactions at
[wallet.google.com](https://wallet.google.com/wallet/plaid/transactions). This userscript reads
that list while you browse and gives it to you as JSON, one record per transaction. Save them
wherever you want:

- **A JSON download:** one click saves the transactions on the page, or your whole history, as
  a plain file. Nothing to sign up for, and nothing leaves your browser.
- **[Homefolder](https://homefolder.ai):** a personal data store where the budgeting tools,
  scripts and AI assistants you choose can read your spending, each with its own scoped token.
  Once connected, every visit to Wallet syncs automatically.

Both at once works too.

- **No bank credentials, no Google API.** It reads the Wallet page you already have open, and
  sends what it finds nowhere but your downloads folder and, if you connect one, your own
  Homefolder.
- **Exact.** Amounts stay the decimal strings Wallet shows; nothing is rounded.
- **Follows each charge to the end** (Homefolder). Pending charges are updated when they post,
  marked `removed` if they disappear, and made immutable a week after they post. When you
  haven't opened Wallet for a while, it clicks *View more transactions* until it reaches what it
  saved last time.
- **One folder** (Homefolder). The token requests `list`, `read`, `create` and `modify` only on
  `finance/expenses/google-wallet`. Modify allows replacing, finalizing or deleting provisional
  records. The script marks missing transactions as removed and keeps their files.
- **Fails loudly, with a clue.** It checks its assumptions about Wallet's page and Homefolder's
  answers on every run. If something changes, it saves nothing wrong and gives you a redacted
  diagnostic report to paste into an issue. See [Troubleshooting](#troubleshooting).

## Install

1. Install a userscript manager: [Tampermonkey](https://www.tampermonkey.net/) or
   [Violentmonkey](https://violentmonkey.github.io/).
2. Install the script:
   **[google-wallet-export.user.js](https://github.com/tsubery/google-wallet-export/raw/main/dist/google-wallet-export.user.js)**.
3. Open [Plaid-linked account transactions](https://wallet.google.com/wallet/plaid/transactions)
   in Google Wallet.

A chip appears in the bottom-right corner, for example *20 read · ready to download*. Click it
to open the panel.

## Download JSON

In the panel, or the userscript menu:

- **Download JSON** saves the transactions the page has loaded.
- **Download full history** first clicks *View more transactions* until Wallet has nothing
  older, then saves everything.

The file is named after the days it covers, `google-wallet.2026-12-01_2026-12-15.json`, and
holds a list of [records](#what-gets-saved), oldest first. Rows the script couldn't read are
left out, and the panel says so.

## Sync to Homefolder

1. Open **[homefolder.ai/connect/google-wallet](https://homefolder.ai/connect/google-wallet)**,
   enter your Homefolder and click **Review requested permissions**.
2. Approve the access on your Homefolder dashboard. Approval creates the folder.
3. Reload the Wallet transactions page.

From then on, each time the list changes the script writes one file per transaction to
`finance/expenses/google-wallet` and the chip sums it up, for example *20 read · 3 new, 1
updated*. **Sync full history** backfills everything Wallet still has. Downloads keep working.

## The panel

- **On this page:** rows shown, rows read, rows it couldn't read, how many were cross-checked
  against Wallet's inline data ("with full details"), the date range, pending against posted, and
  how many older pages it loaded.
- **Saved to Homefolder:** records created, updated, marked removed, made final, left unchanged
  and failed, and how many the folder now holds.
- **Spending shown:** posted spending, pending charges and refunds for the transactions on the
  page, per currency, and which cards they were on.
- **Problems:** what went wrong, row by row, when the chip is amber or red.
- **Buttons:** the downloads, **Sync now** and **Sync full history** once Homefolder is connected
  (**Connect Homefolder** until then), and **Copy diagnostic report**. The userscript menu has
  the same commands.

Escape or a click elsewhere closes the panel.

## What gets saved

Each transaction is one record. A download holds a list of them; in Homefolder each is a file
named `<date>.<id>.json` in `finance/expenses/google-wallet`:

```json
{
  "id": "CAbc123-blue_1",
  "status": "pending",
  "date": "2026-12-15",
  "transacted_at": "2026-12-15T15:30:00Z",
  "merchant": "Blue Bottle Coffee",
  "description": "BLUE BOTTLE COFFEE SAN FRANCISCO CA",
  "amount": "4.50",
  "currency": "USD",
  "direction": "debit",
  "category": "Food & drink",
  "category_id": "food_drink",
  "card": "Visa •••• 4242",
  "card_ending": "4242",
  "location": { "address": "1 Ferry Building, San Francisco, CA", "latitude": 37.7955, "longitude": -122.3937 },
  "url": "https://wallet.google.com/wallet/transactions/CAbc123-blue_1"
}
```

| Field | Notes |
| --- | --- |
| `id` | Wallet's transaction id. Also recorded as the document's Homefolder source id. |
| `status` | `pending` or `posted`; in Homefolder also `removed` (see below). |
| `date` | The day Wallet lists the transaction under. |
| `amount`, `direction` | An unsigned decimal string, so no rounding ever happens; `debit` is money spent, `credit` money back. |
| `transacted_at`, `description`, `location` | Only on a full page load: Wallet leaves them out of the list it renders after in-app navigation or *View more*. Once saved, later syncs keep them. |
| `category`, `category_id` | Wallet's category, when it shows one. |

[`schema/transaction.schema.json`](schema/transaction.schema.json) describes every field. To have
Homefolder reject anything else, set it as the folder's schema with a token that has
`manage`. The names also match the filename pattern `{date:YYYY-MM-DD}.{id}.json`, which
lets readers ask Homefolder for a date range.

### Lifecycle in Homefolder

| Wallet shows | The file |
| --- | --- |
| A new transaction | Is created. |
| A pending charge that posted, or any other change | Is updated in place. The filename stays the same even if the date moves. |
| Nothing, for a provisional transaction dated after the oldest day on the page | Gets `"status": "removed"`. A declined authorization, or a pending charge that posted under a new id, ends up here. If it reappears, it is restored. |
| A posted transaction 7 days old | Is made **final**: Homefolder will never let it change again. |

Removal is only inferred on the transactions list itself, and only when every row on the page
was understood.

## Troubleshooting

Scripts that read someone else's website break when the site changes. This one is built to tell
you exactly how it broke:

- **Amber chip:** the sync or download finished, but something looked wrong, for example a row
  it couldn't read or dates out of order. The other transactions were still saved.
- **Red chip:** the sync or download stopped, or some writes failed.
- **Click the chip** to see the problem, then **Copy diagnostic report** to copy a report to the
  clipboard. It is also printed to the browser console the first time each problem happens.

The report is plain text between two dashed lines. It contains:

- the script, userscript manager and browser versions, and the time zone;
- the stage that failed and the assertion that didn't hold, e.g. *link label reads
  '<merchant> on <date>, <amount>, …'*;
- what the page looked like to the parser: how many elements each selector matched, the inline
  data blocks found and the layout of their records, and a copy of one row's markup;
- the last few hundred log lines.

It is redacted where it is produced, so it is safe to share. Merchant names and other words
become `Xxxxx`, digits become `9`, and transaction ids and logos are replaced with placeholders.
Wallet's own class names and fixed label words (*Pending*, *ending in*, month names) are kept,
because they are what changes when the site does. Unusual spaces are spelled out as
`⟨U+2006⟩`. For example:

```text
aria-label="Xxxx Xxxxxx Xxxxxx on Dec 99, $9.99⏎, Pending, Visa⟨U+2006⟩ending in⟨U+2006⟩9 9 9 9.   Open to view…"
```

The console also shows every step as it runs, tagged `[wallet-export]` and `[homefolder]`. Step
details are logged at debug level: in Chrome, select **Verbose** in the console's level menu to
see them.

## Privacy

The script runs only on `wallet.google.com` and on its own setup page. Without Homefolder it
makes no network requests at all: downloads are built in your browser. With Homefolder it sends
transactions to the Homefolder you chose, through your userscript manager rather than the page,
so Wallet's scripts never see the Homefolder token. The token stays in the userscript manager's
storage. Revoke it from your Homefolder dashboard at any time.

Logs and diagnostic reports name transaction ids, dates, statuses and counts, never merchants or
amounts. The panel's spending totals and card names are shown only to you, inside a closed shadow
root that Wallet's scripts can't read, and are left out of reports. Reports include your browser's time zone, since date problems depend on it.

## Configuration

Settings live in [`src/config.js`](src/config.js): the folder, the download's filename prefix, how many days until posted
transactions become final, and how many pages to load automatically. Run `npm run build` after
changing them and install `dist/google-wallet-export.user.js` from your copy.

For a self-hosted Homefolder, change `homefolderOrigin` in `src/config.js` along with the
`@match`, `@require` and `@connect` lines in [`scripts/build.js`](scripts/build.js).

## How it works

1. **Read the list.** Wallet's class names are minified and change between releases, so each
   row is read from its accessible label: *"Blue Bottle Coffee on Dec 15, $4.50, Pending, Visa
   ending in 4 2 4 2"*. The year Wallet leaves out is inferred from today's date.
2. **Enrich it.** On a full page load, Wallet also inlines the first 20 transactions as data. The
   script reads it as JSON, without running any page code, and keeps it only where it agrees
   with the visible row on amount, merchant, status and card.
3. **Download,** when asked: the records, validated against the schema, sorted oldest first,
   handed to the browser as a file.
4. **Catch up** (Homefolder). If the page doesn't reach back to the newest saved day, it clicks
   *View more transactions*, up to 5 times per sync. Without Homefolder it clicks nothing
   unless you ask for the full history.
5. **Plan, then write** (Homefolder). It compares the page with the folder and writes only what
   changed. If another device changed a file meanwhile, it rereads that file and tries once
   more.
6. **Watch.** Wallet re-renders as you navigate. The script reads the page again, and syncs it,
   whenever the list of transactions or their statuses change.

## Development

Requires Node.js 22 or later.

```sh
npm ci
npm test            # unit, integration and end-to-end tests
npm run lint
npm run build       # writes dist/google-wallet-export.user.js
npm run check       # all of the above, and fails if dist/ is stale
```

The tests use made-up transactions in pages shaped like Wallet's
([`test/helpers/wallet-page.js`](test/helpers/wallet-page.js)) and an in-memory Homefolder. The
end-to-end test runs the built userscript in [jsdom](https://github.com/jsdom/jsdom) the way a
userscript manager would, with Trusted Types enforced the way Wallet enforces them: HTML strings
(`innerHTML` and similar) throw. ESLint rejects those properties in `src/` for the same reason.

To check the parser against the real thing, save the transactions page from your browser and
point the opt-in test at it. Saved pages contain your transactions, so `.gitignore` keeps HTML
files out of the repository:

```sh
WALLET_SAMPLE=~/wallet-sample.html node --test test/sample.test.js
```

`dist/` is committed because userscript managers install and update from it. CI fails if it
doesn't match `src/`. Bump `version` in `package.json` for every release so installed copies
update.

## License

[MIT](LICENSE)
