import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatDay, formatMoney, summarizeRecords, toNanos } from "../src/stats.js";

const record = (status, amount, extra = {}) => ({
  id: `id${Math.random()}`, status, date: "2026-12-10", amount, currency: "USD", direction: "debit", card: "Visa •••• 4242", ...extra,
});

describe("toNanos", () => {
  it("converts decimal strings exactly", () => {
    assert.equal(toNanos("2050.00"), 2_050_000_000_000n);
    assert.equal(toNanos("0.1"), 100_000_000n);
    assert.equal(toNanos("1.000000001"), 1_000_000_001n);
  });
});

describe("summarizeRecords", () => {
  it("splits spending by status and direction, without float drift", () => {
    const summary = summarizeRecords([
      record("posted", "0.10"),
      record("posted", "0.20"),
      record("pending", "5.00", { date: "2026-12-15" }),
      record("posted", "3.00", { direction: "credit", date: "2026-12-01" }),
      record("removed", "99.00"),
      record("posted", "7.00", { card: "Mastercard •••• 5454" }),
    ]);
    assert.deepEqual(summary.statuses, { posted: 4, pending: 1, removed: 1 });
    assert.equal(summary.from, "2026-12-01");
    assert.equal(summary.to, "2026-12-15");
    assert.deepEqual(summary.cards, [{ card: "Visa •••• 4242", count: 5 }, { card: "Mastercard •••• 5454", count: 1 }]);
    assert.deepEqual(summary.totals, [{ currency: "USD", spent: 7_300_000_000n, pending: 5_000_000_000n, refunds: 3_000_000_000n }]);
  });

  it("keeps currencies apart", () => {
    const { totals } = summarizeRecords([record("posted", "1.00"), record("posted", "2.00", { currency: "EUR" })]);
    assert.deepEqual(totals.map(t => [t.currency, t.spent]), [["USD", 1_000_000_000n], ["EUR", 2_000_000_000n]]);
  });

  it("handles an empty page", () => {
    assert.deepEqual(summarizeRecords([]), { count: 0, statuses: {}, from: null, to: null, cards: [], totals: [] });
  });
});

describe("formatting", () => {
  it("formats money in the given locale and survives an unknown currency", () => {
    assert.equal(formatMoney(2_050_000_000_000n, "USD", "en-US"), "$2,050.00");
    assert.equal(formatMoney(1_500_000_000n, "?", "en-US"), "1.50 ?");
  });

  it("shows the year only when it isn't this year", () => {
    assert.equal(formatDay("2026-12-11", 2026, "en-US"), "Dec 11");
    assert.equal(formatDay("2025-12-11", 2026, "en-US"), "Dec 11, 2025");
  });
});
