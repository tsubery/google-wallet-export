import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findViewMoreButton, parseTransactionItem, scrapeTransactions } from "../src/dom.js";
import { NOW, TRANSACTIONS, itemHtml, transaction, walletDom } from "./helpers/wallet-page.js";

function itemFor(t, edit = html => html) {
  const { document } = walletDom({ transactions: [] }).window;
  document.querySelector("ul").innerHTML = edit(itemHtml(t));
  return document.querySelector('[data-id="transaction-item"]');
}

describe("parseTransactionItem", () => {
  it("reads a pending transaction", () => {
    assert.deepEqual(parseTransactionItem(itemFor(transaction("CAbc123-blue_1")), NOW), {
      id: "CAbc123-blue_1",
      url: "https://wallet.google.com/wallet/transactions/CAbc123-blue_1",
      merchant: "Blue Bottle Coffee",
      date: "2026-12-15",
      amount: "4.50",
      symbol: "$",
      sign: "",
      status: "pending",
      cardNetwork: "Visa",
      cardEnding: "4242",
      category: { id: "food_drink", label: "Food & drink" },
    });
  });

  it("reads a posted transaction on another card", () => {
    const item = parseTransactionItem(itemFor(transaction("CMno345-groc_5")), NOW);
    assert.equal(item.status, "posted");
    assert.equal(item.cardNetwork, "Mastercard");
    assert.equal(item.cardEnding, "5454");
    assert.equal(item.date, "2026-12-08");
  });

  it("keeps ' on ' and entities in merchant names", () => {
    assert.equal(parseTransactionItem(itemFor(transaction("CJkl012-main_4")), NOW).merchant, "Shop on Main");
    const hotel = parseTransactionItem(itemFor(transaction("CGhi789-hotel3")), NOW);
    assert.equal(hotel.merchant, "Harbor Hotel & Suites");
    assert.equal(hotel.amount, "1240.00");
    assert.equal(hotel.category, null, "a merchant logo is not a category");
  });

  it("reads a label without the line break before the status", () => {
    const item = itemFor(transaction("CAbc123-blue_1"), html => html.replace("$4.50\n, Pending,", "$4.50, Pending,"));
    assert.equal(parseTransactionItem(item, NOW).amount, "4.50");
  });

  it("keeps statuses other than Pending verbatim", () => {
    const item = itemFor(transaction("CAbc123-blue_1"), html => html.replace("Pending,", "Declined,"));
    assert.equal(parseTransactionItem(item, NOW).status, "declined");
  });

  it("explains what it couldn't read", () => {
    const t = transaction("CAbc123-blue_1");
    assert.throws(() => parseTransactionItem(itemFor(t, html => html.replace(/aria-label="[^"]*"/, 'aria-label="Coffee"')), NOW), /link label reads/);
    assert.throws(() => parseTransactionItem(itemFor(t, html => html.replace("./transactions/CAbc123-blue_1", "./transactions/x")), NOW), /transaction id/);
    assert.throws(() => parseTransactionItem(itemFor(t, html => html.replace(/<a [^>]*>/, "<span>")), NOW), /links to its details/);
  });
});

describe("scrapeTransactions", () => {
  it("reads every row in page order", () => {
    const { document } = walletDom().window;
    const { transactions, failures } = scrapeTransactions(document, NOW);
    assert.deepEqual(failures, []);
    assert.deepEqual(transactions.map(t => t.id), TRANSACTIONS.map(t => t.id));
  });

  it("skips a broken row, reports it and keeps the rest", () => {
    const { document } = walletDom().window;
    document.querySelectorAll("a")[1].setAttribute("aria-label", "something else");
    const { transactions, failures } = scrapeTransactions(document, NOW);
    assert.equal(transactions.length, TRANSACTIONS.length - 1);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].index, 1);
    assert.match(failures[0].message, /link label/);
    assert.equal(failures[0].details.label, "xxxxxxxxx xxxx", "labels are redacted");
    assert.match(failures[0].row, /^<div data-id="transaction-item">/);
    assert.ok(!failures[0].row.includes("Corner Pharmacy"), "the row copy is redacted");
  });

  it("lists a transaction rendered twice once, and says so", () => {
    const { document } = walletDom({ transactions: [TRANSACTIONS[0], TRANSACTIONS[0]] }).window;
    const { transactions, duplicates, rows } = scrapeTransactions(document, NOW);
    assert.equal(transactions.length, 1);
    assert.deepEqual(duplicates, ["CAbc123-blue_1"]);
    assert.equal(rows, 2);
  });
});

describe("findViewMoreButton", () => {
  it("finds the button by its text", () => {
    assert.equal(findViewMoreButton(walletDom().window.document)?.getAttribute("role"), "button");
    assert.equal(findViewMoreButton(walletDom({ viewMore: false }).window.document), null);
  });
});
