import { assert } from "./assert.js";
import { currencyForSymbol } from "./money.js";

// Key order of every stored record, so a rewrite that changes nothing produces identical JSON.
export const RECORD_FIELDS = [
  "id", "status", "date", "transacted_at", "merchant", "description", "amount", "currency", "direction",
  "category", "category_id", "card", "card_ending", "location", "url",
];

/**
 * The record stored in Homefolder for one transaction: what the list shows, plus the inline page
 * data when there is some. If the two disagree, the page layout has probably changed, so the
 * inline data is dropped rather than trusted; `warning` says why.
 */
export function buildRecord(listed, inline) {
  const record = {
    id: listed.id,
    status: listed.status,
    date: listed.date,
    merchant: listed.merchant,
    amount: listed.amount,
    currency: currencyForSymbol(listed.symbol),
    // Refunds haven't been observed; Wallet shows purchases unsigned, so a "+" is taken as money in.
    direction: listed.sign === "+" ? "credit" : "debit",
    category: listed.category?.label,
    category_id: listed.category?.id,
    card: `${listed.cardNetwork} •••• ${listed.cardEnding}`,
    card_ending: listed.cardEnding,
    url: listed.url,
  };
  if (!inline) return { record: canonicalRecord(record), warning: null };

  const mismatch = disagreement(listed, inline);
  if (mismatch) {
    return { record: canonicalRecord(record), warning: `inline page data disagrees on ${mismatch}; using the list only` };
  }

  return {
    record: canonicalRecord({
      ...record,
      transacted_at: inline.transactedAt,
      description: inline.description,
      currency: inline.currency,
      category: (listed.category ?? inline.category)?.label,
      category_id: (listed.category ?? inline.category)?.id,
      location: inline.location,
    }),
    warning: null,
  };
}

function disagreement(listed, inline) {
  if (listed.amount !== inline.amount) return "amount";
  if (listed.merchant !== inline.merchant) return "merchant";
  if (inline.status && inline.status !== listed.status) return "status";
  if (!inline.cardName.endsWith(listed.cardEnding)) return "card";
  return null;
}

const RULES = {
  id: value => /^[A-Za-z0-9_-]{6,64}$/.test(value),
  status: value => typeof value === "string" && value.length > 0,
  date: value => /^\d{4}-\d{2}-\d{2}$/.test(value),
  transacted_at: value => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value),
  merchant: value => typeof value === "string" && value.length > 0,
  description: value => typeof value === "string",
  amount: value => /^\d+\.\d{2,9}$/.test(value),
  currency: value => /^[A-Z]{3}$/.test(value),
  direction: value => value === "debit" || value === "credit",
  category: value => typeof value === "string",
  category_id: value => /^[a-z0-9_]+$/.test(value),
  card: value => typeof value === "string" && value.length > 0,
  card_ending: value => /^\d{4,5}$/.test(value),
  location: value => value && typeof value === "object" && typeof value.address === "string",
  url: value => /^https:\/\/wallet\.google\.com\//.test(value),
};
const REQUIRED = ["id", "status", "date", "merchant", "amount", "direction", "card", "card_ending", "url"];

/**
 * The last check before a record is written; schema/transaction.schema.json says the same.
 * Names the offending fields and their types, not their values.
 */
export function assertValidRecord(record) {
  const missing = REQUIRED.filter(field => record[field] === undefined);
  const invalid = Object.keys(RULES).filter(field => record[field] !== undefined && !RULES[field](record[field]));
  assert(missing.length === 0 && invalid.length === 0, "record has every required field, each well formed", {
    id: record.id,
    missing,
    invalid: Object.fromEntries(invalid.map(field => [field, typeof record[field]])),
  });
}

/** Fields in RECORD_FIELDS order, then any unknown ones; null and undefined fields are dropped. */
export function canonicalRecord(record) {
  const keys = [...RECORD_FIELDS, ...Object.keys(record).filter(key => !RECORD_FIELDS.includes(key)).sort()];
  return Object.fromEntries(keys.filter(key => record[key] !== undefined && record[key] !== null).map(key => [key, record[key]]));
}

// Homefolder may hand JSON back with its keys reordered, so compare with every level sorted.
export function sameRecord(a, b) {
  return sortedJson(canonicalRecord(a)) === sortedJson(canonicalRecord(b));
}

function sortedJson(value) {
  return JSON.stringify(value, (_key, inner) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.keys(inner).sort().map(key => [key, inner[key]]))
      : inner,
  );
}
