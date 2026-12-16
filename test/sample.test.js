// Checks the parser against a Wallet page you saved yourself (File > Save page as…):
//
//   WALLET_SAMPLE=~/wallet-sample.html npm test
//
// Saved pages hold real transactions, so they are never committed. Without the variable this
// test is skipped.
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { scrapePage } from "../src/page.js";

const path = process.env.WALLET_SAMPLE;

describe("a saved Wallet page", { skip: !path && "set WALLET_SAMPLE to a saved Wallet page to run" }, () => {
  it("parses completely and agrees with its inline data", async () => {
    const savedAt = (await stat(path)).mtime;
    const { document } = new JSDOM(await readFile(path, "utf8"), { url: "https://wallet.google.com/wallet/plaid/transactions" }).window;
    const page = scrapePage(document, savedAt);
    const rows = document.querySelectorAll('[data-id="transaction-item"]').length;

    assert.ok(rows > 0, "the page lists transactions");
    assert.deepEqual(page.failures, []);
    assert.deepEqual(page.warnings, []);
    assert.equal(page.records.length, rows);
    assert.ok(page.records.every(record => record.transacted_at), "inline data covers every row of a full page load");
    console.log(`checked ${rows} transactions from ${page.coverage.from} on`);
  });
});
