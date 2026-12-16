import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseTransactionItem } from "../src/dom.js";
import { decodeTransactionRecord } from "../src/embedded.js";
import { buildRecord, canonicalRecord, sameRecord } from "../src/record.js";
import { NOW, inlineRecord, itemHtml, transaction, walletDom } from "./helpers/wallet-page.js";

function listed(id) {
  const { document } = walletDom({ transactions: [] }).window;
  document.querySelector("ul").innerHTML = itemHtml(transaction(id));
  return parseTransactionItem(document.querySelector('[data-id="transaction-item"]'), NOW);
}

const inline = id => decodeTransactionRecord(inlineRecord(transaction(id)));

describe("buildRecord", () => {
  it("combines the list with the inline data", () => {
    const { record, warning } = buildRecord(listed("CAbc123-blue_1"), inline("CAbc123-blue_1"));
    assert.equal(warning, null);
    assert.deepEqual(record, {
      id: "CAbc123-blue_1",
      status: "pending",
      date: "2026-12-15",
      transacted_at: "2026-12-15T15:30:00Z",
      merchant: "Blue Bottle Coffee",
      description: "BLUE BOTTLE COFFEE SAN FRANCISCO CA",
      amount: "4.50",
      currency: "USD",
      direction: "debit",
      category: "Food & drink",
      category_id: "food_drink",
      card: "Visa •••• 4242",
      card_ending: "4242",
      location: { address: "1 Ferry Building, San Francisco, CA", latitude: 37.7955, longitude: -122.3937 },
      url: "https://wallet.google.com/wallet/transactions/CAbc123-blue_1",
    });
    assert.deepEqual(Object.keys(record), Object.keys(canonicalRecord(record)), "fields are in canonical order");
  });

  it("stands on the list alone", () => {
    const { record } = buildRecord(listed("CJkl012-main_4"), undefined);
    assert.deepEqual(record, {
      id: "CJkl012-main_4",
      status: "posted",
      date: "2026-12-12",
      merchant: "Shop on Main",
      amount: "32.10",
      currency: "USD",
      direction: "debit",
      category: "Shopping",
      category_id: "shopping",
      card: "Visa •••• 4242",
      card_ending: "4242",
      url: "https://wallet.google.com/wallet/transactions/CJkl012-main_4",
    });
  });

  it("takes the category from the inline data when the list shows a logo", () => {
    const { record } = buildRecord(listed("CGhi789-hotel3"), inline("CGhi789-hotel3"));
    assert.equal(record.category, "Travel");
    assert.equal(record.category_id, "travel");
  });

  it("drops inline data that disagrees with the list", () => {
    for (const [field, edit] of [
      ["amount", r => (r.amount = "4.51")],
      ["merchant", r => (r.merchant = "Red Bottle")],
      ["status", r => (r.status = "posted")],
      ["card", r => (r.cardName = "Visa •••• 9999")],
    ]) {
      const data = inline("CAbc123-blue_1");
      edit(data);
      const { record, warning } = buildRecord(listed("CAbc123-blue_1"), data);
      assert.match(warning, new RegExp(`disagrees on ${field}`));
      assert.equal(record.description, undefined);
    }
  });

  it("marks money in as a credit", () => {
    const refund = { ...listed("CJkl012-main_4"), sign: "+" };
    assert.equal(buildRecord(refund).record.direction, "credit");
  });
});

describe("sameRecord", () => {
  it("ignores key order at every level", () => {
    const a = { id: "x", location: { address: "a", latitude: 1 }, amount: "1.00" };
    const b = { amount: "1.00", location: { latitude: 1, address: "a" }, id: "x" };
    assert.ok(sameRecord(a, b));
    assert.ok(!sameRecord(a, { ...b, amount: "1.01" }));
  });
});
