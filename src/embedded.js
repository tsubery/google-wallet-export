import { assert } from "./assert.js";
import { categoryFromIcon } from "./categories.js";
import { TRANSACTION_ID, normalizeSpace } from "./dom.js";
import { amountFromUnitsAndNanos } from "./money.js";
import { shapeOf } from "./redact.js";

/*
 * On a full page load Wallet inlines the first page of transactions as positional arrays in
 * `AF_initDataCallback({key: 'ds:1', data: [...]})` scripts. They carry details the list doesn't
 * show: the exact time, the bank's own description, the ISO currency and the store's address.
 * Pages reached by in-app navigation or "View more" don't have them, so this data only enriches
 * what the list shows. Field positions were read off a live page:
 *
 *   [0] id  [1] [currency, units, nanos]
 *   [2] merchant: [1] name, [4] [address, [lat, lng]], [12] [category icon URL]
 *   [3] [epoch seconds]  [4] card: [0] "Visa •••• 1234"  [5] 1 posted, 2 pending  [7] description
 *
 * The list shows the merchant's logo instead of the category icon when it has one, so the
 * category icon here is the only category some transactions have.
 */
const STATUS_CODES = { 1: "posted", 2: "pending" };

/**
 * Decoded transactions from every data block that holds them, keyed by id. `blocks` summarizes
 * every block found, so a report shows when the transactions moved to another block or shape.
 */
export function embeddedTransactions(scriptTexts) {
  const transactions = new Map();
  const failures = [];
  const blocks = [];

  for (const { key, data } of extractDataBlocks(scriptTexts)) {
    const records = data?.[0];
    const holdsTransactions = Array.isArray(records) && records.length > 0 && records.every(looksLikeTransaction);
    blocks.push({ key, holdsTransactions, entries: Array.isArray(records) ? records.length : null, firstEntryShape: shapeOf(Array.isArray(records) ? records[0] : records) });
    if (!holdsTransactions) continue;

    for (const record of records) {
      try {
        const transaction = decodeTransactionRecord(record);
        transactions.set(transaction.id, transaction);
      } catch (error) {
        failures.push({ key, id: record[0], message: error.message, details: error.details, recordShape: shapeOf(record) });
      }
    }
  }

  return { transactions, failures, blocks };
}

export function decodeTransactionRecord(record) {
  const [id, money, merchant, time, card, statusCode, , description] = record;
  assert(typeof id === "string" && TRANSACTION_ID.test(id), "record[0] is a transaction id", { id });
  assert(Array.isArray(money) && /^[A-Z]{3}$/.test(money[0]), "record[1] is [currency, units, nanos]", { id, shape: shapeOf(money) });
  assert(Array.isArray(merchant) && typeof merchant[1] === "string", "record[2][1] is the merchant name", { id, shape: shapeOf(merchant) });
  assert(Array.isArray(time) && Number.isInteger(time[0]) && time[0] > 1e9, "record[3][0] is epoch seconds", { id, shape: shapeOf(time) });
  assert(Array.isArray(card) && typeof card[0] === "string", "record[4][0] is the card name", { id, shape: shapeOf(card) });

  return {
    id,
    amount: amountFromUnitsAndNanos(money[1] ?? 0, money[2] ?? 0),
    currency: money[0],
    merchant: normalizeSpace(merchant[1]),
    transactedAt: new Date(time[0] * 1000).toISOString().replace(".000Z", "Z"),
    status: STATUS_CODES[statusCode] ?? null,
    description: typeof description === "string" && description.trim() ? normalizeSpace(description) : null,
    location: decodeLocation(merchant[4]),
    category: categoryFromIcon(Array.isArray(merchant[12]) ? merchant[12][0] : null),
    cardName: normalizeSpace(card[0]),
  };
}

function decodeLocation(place) {
  if (!Array.isArray(place) || typeof place[0] !== "string" || !place[0].trim()) return null;

  const [latitude, longitude] = Array.isArray(place[1]) ? place[1] : [];
  const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);
  return { address: normalizeSpace(place[0]), ...(hasCoordinates ? { latitude, longitude } : {}) };
}

function looksLikeTransaction(record) {
  return Array.isArray(record) && typeof record[0] === "string" && Array.isArray(record[1]) &&
    typeof record[1][0] === "string" && Array.isArray(record[3]);
}

/** Finds `data: [...]` in each AF_initDataCallback script without evaluating page code. */
export function extractDataBlocks(scriptTexts) {
  const blocks = [];

  for (const text of scriptTexts) {
    if (!text.includes("AF_initDataCallback")) continue;
    const dataAt = text.search(/\bdata:\s*\[/);
    if (dataAt < 0) continue;

    const json = readArrayLiteral(text, text.indexOf("[", dataAt));
    if (json === null) continue;
    try {
      blocks.push({ key: /\bkey:\s*(['"])(.*?)\1/.exec(text)?.[2] ?? null, data: JSON.parse(json) });
    } catch {
      // Not JSON after all: some other callback shape. Nothing to decode.
    }
  }

  return blocks;
}

// Returns the array literal starting at `open` as JSON text, or null if it never closes.
// Trailing commas are dropped: pages saved through a pretty-printer have them.
function readArrayLiteral(text, open) {
  let depth = 0;
  let inString = false;
  let out = "";

  for (let i = open; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      out += char;
      if (char === "\\") out += text[++i];
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') inString = true;
    else if (char === "[" || char === "{") depth++;
    else if (char === "]" || char === "}") depth--;
    else if (char === "," && "]}".includes(text[nextNonSpace(text, i + 1)])) continue;

    out += char;
    if (depth === 0) return out;
  }

  return null;
}

function nextNonSpace(text, from) {
  let i = from;
  while (i < text.length && /\s/.test(text[i])) i++;
  return i;
}
