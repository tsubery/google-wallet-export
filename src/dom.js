import { assert } from "./assert.js";
import { categoryFromIcon } from "./categories.js";
import { parseDisplayDate } from "./dates.js";
import { parseDisplayAmount } from "./money.js";
import { redactText, rowSkeleton } from "./redact.js";

export const ITEM_SELECTOR = '[data-id="transaction-item"]';
export const TRANSACTION_ID = /^[A-Za-z0-9_-]{6,64}$/;

// Wallet's class names are minified and change between releases. The link's accessible label is
// the stable part: "<merchant> on <date>, <amount>, [<status>, ]<card> ending in 1 2 3 4.  Open to…"
// The merchant is matched greedily so a name containing " on " still parses.
const LABEL =
  /^(?<merchant>.+) on (?<date>[A-Z][a-z]+\.? \d{1,2}(?:, \d{4})?|Today|Yesterday), (?<amount>[+\-\u2212]?[^\d\s,]*\d[\d,]*(?:\.\d+)?) ?, (?<details>.+?)\. Open to view\b/u;
const CARD = /^(?<network>.+?) ending in (?<digits>[\d ]+)$/;

/**
 * Parses every transaction rendered in `root`. A malformed item is reported in `failures`, with
 * a redacted copy of its markup, and skipped, so one odd row doesn't block the rest.
 */
export function scrapeTransactions(root, now) {
  const transactions = [];
  const failures = [];
  const duplicates = [];
  const items = root.querySelectorAll(ITEM_SELECTOR);

  items.forEach((item, index) => {
    try {
      const transaction = parseTransactionItem(item, now);
      if (transactions.some(t => t.id === transaction.id)) duplicates.push(transaction.id);
      else transactions.push({ ...transaction, index });
    } catch (error) {
      failures.push({ index, message: error.message, details: error.details, row: rowSkeleton(item) });
    }
  });

  assert(transactions.length + failures.length + duplicates.length === items.length, "every row is parsed, failed or a duplicate", {
    rows: items.length, parsed: transactions.length, failed: failures.length, duplicates: duplicates.length,
  });
  return { transactions, failures, duplicates, rows: items.length };
}

export function parseTransactionItem(item, now) {
  const link = item.querySelector('a[href*="transactions/"]');
  assert(link, "transaction item links to its details page");

  const url = new URL(link.getAttribute("href"), link.baseURI);
  const id = url.pathname.split("/").pop();
  assert(TRANSACTION_ID.test(id), "details link ends in a transaction id", { path: redactText(url.pathname) });

  const label = normalizeSpace(link.getAttribute("aria-label") ?? "");
  const match = LABEL.exec(label);
  assert(match, "link label reads '<merchant> on <date>, <amount>, [<status>, ]<card> ending in <digits>. Open to view…'", {
    id, label: redactText(label),
  });

  const { merchant, date, amount, details } = match.groups;
  const parts = details.split(", ");
  const card = CARD.exec(parts.pop());
  assert(card, "label ends with '<network> ending in <digits>'", { id, label: redactText(label) });
  const cardEnding = card.groups.digits.replaceAll(" ", "");
  assert(/^\d{4,5}$/.test(cardEnding), "card ending has 4 or 5 digits", { id, label: redactText(label) });

  const money = parseDisplayAmount(amount);
  return {
    id,
    url: url.href,
    merchant,
    date: parseDisplayDate(date, now),
    amount: money.amount,
    symbol: money.symbol,
    sign: money.sign,
    status: statusFromLabels(parts),
    cardNetwork: card.groups.network,
    cardEnding,
    category: categoryFromIcon(item.querySelector('img[src*="/category_icons/"]')?.getAttribute("src")),
  };
}

// Only "Pending" has been observed. Any other label becomes the status as is, and such a
// transaction is never written final.
function statusFromLabels(labels) {
  if (labels.length === 0) return "posted";
  if (labels.some(label => /^pending$/i.test(label))) return "pending";
  return labels.join(" ").toLowerCase();
}

export function findViewMoreButton(root) {
  return [...root.querySelectorAll('button, [role="button"]')].find(element =>
    /^view more transactions$/i.test(normalizeSpace(element.textContent)),
  ) ?? null;
}

export function normalizeSpace(text) {
  return String(text).replace(/\s+/gu, " ").trim();
}
