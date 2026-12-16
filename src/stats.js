// Figures for the status panel. Money is summed in integer nanos, never floats.
const NANOS_PER_UNIT = 1_000_000_000n;

/**
 * Counts and totals over the records read from the page. "Spent" is posted debits, "pending" is
 * pending debits, "refunds" is credits; removed transactions count toward nothing.
 */
export function summarizeRecords(records) {
  const statuses = {};
  const cards = new Map();
  const totals = new Map();
  let from = null;
  let to = null;

  for (const record of records) {
    statuses[record.status] = (statuses[record.status] ?? 0) + 1;
    cards.set(record.card, (cards.get(record.card) ?? 0) + 1);
    if (from === null || record.date < from) from = record.date;
    if (to === null || record.date > to) to = record.date;

    const currency = record.currency ?? "?";
    if (!totals.has(currency)) totals.set(currency, { currency, spent: 0n, pending: 0n, refunds: 0n });
    const total = totals.get(currency);
    const nanos = toNanos(record.amount);
    if (record.direction === "credit") total.refunds += nanos;
    else if (record.status === "pending") total.pending += nanos;
    else if (record.status === "posted") total.spent += nanos;
  }

  return {
    count: records.length,
    statuses,
    from,
    to,
    cards: [...cards].map(([card, count]) => ({ card, count })).sort((a, b) => b.count - a.count),
    totals: [...totals.values()],
  };
}

/** "2050.00" → 2050000000000n */
export function toNanos(amount) {
  const [whole, fraction = ""] = String(amount).split(".");
  return BigInt(whole) * NANOS_PER_UNIT + BigInt(fraction.padEnd(9, "0").slice(0, 9));
}

export function formatMoney(nanos, currency, locale) {
  const value = Number(nanos) / 1e9;
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

/** "2026-12-11" → "Dec 11" (with the year when it isn't `thisYear`). */
export function formatDay(isoDate, thisYear, locale) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString(locale, { month: "short", day: "numeric", ...(year === thisYear ? {} : { year: "numeric" }) });
}
