import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { expandHistory, isTransactionsList, oldestDate, scrapePage } from "../src/page.js";
import { silentLog } from "./helpers/fake-homefolder.js";
import { NOW, TRANSACTIONS, serveMorePages, walletDom } from "./helpers/wallet-page.js";

const location = href => new URL(href);

describe("isTransactionsList", () => {
  it("matches only the Plaid transaction list", () => {
    assert.ok(isTransactionsList(location("https://wallet.google.com/wallet/plaid/transactions")));
    assert.ok(isTransactionsList(location("https://wallet.google.com/wallet/plaid/transactions/?hl=en")));
    assert.ok(!isTransactionsList(location("https://wallet.google.com/wallet/plaid/transactions/CAbc123")));
    assert.ok(!isTransactionsList(location("https://wallet.google.com/wallet/home")));
    assert.ok(!isTransactionsList(location("https://example.com/wallet/plaid/transactions")));
  });
});

describe("scrapePage", () => {
  it("builds a record per row and reports how far back the page is complete", () => {
    const { document } = walletDom().window;
    const page = scrapePage(document, NOW);
    assert.equal(page.records.length, TRANSACTIONS.length);
    assert.deepEqual(page.coverage, { from: "2026-12-01" });
    assert.deepEqual(page.failures, []);
    assert.deepEqual(page.warnings, []);
    assert.equal(page.records[0].description, "BLUE BOTTLE COFFEE SAN FRANCISCO CA");
  });

  it("reads pages saved through a pretty-printer", () => {
    const { document } = walletDom({ pretty: true }).window;
    assert.equal(scrapePage(document, NOW).records[0].transacted_at, "2026-12-15T15:30:00Z");
  });

  it("works from the list alone after in-app navigation", () => {
    const { document } = walletDom({ inline: [] }).window;
    const page = scrapePage(document, NOW);
    assert.equal(page.records.length, TRANSACTIONS.length);
    assert.equal(page.records[0].description, undefined);
  });

  it("claims no coverage when a row could not be read", () => {
    const { document } = walletDom().window;
    document.querySelector("a").setAttribute("aria-label", "unexpected");
    const page = scrapePage(document, NOW);
    assert.equal(page.coverage, null);
    assert.equal(page.failures.length, 1);
  });

  it("claims no coverage for an empty page", () => {
    assert.equal(scrapePage(walletDom({ transactions: [] }).window.document, NOW).coverage, null);
  });
});

describe("scrapePage sanity checks", () => {
  it("warns when rows are not newest first", () => {
    const { document } = walletDom({ transactions: [TRANSACTIONS[3], TRANSACTIONS[0]] }).window;
    const [warning] = scrapePage(document, NOW).warnings;
    assert.match(warning, /rows 0 and 1 are not newest first \(CJkl012-main_4 2026-12-12, then CAbc123-blue_1 2026-12-15\)/);
  });

  it("warns about a row listed twice", () => {
    const { document } = walletDom({ transactions: [TRANSACTIONS[0], TRANSACTIONS[0]], inline: [TRANSACTIONS[0]] }).window;
    assert.deepEqual(scrapePage(document, NOW).warnings, ["listed more than once: CAbc123-blue_1"]);
  });

  it("warns about inline data the list lacks, unless the snapshot may be stale", () => {
    const { document } = walletDom({ transactions: TRANSACTIONS.slice(1), inline: TRANSACTIONS }).window;
    assert.match(scrapePage(document, NOW).warnings[0], /inline data has 1 transaction\(s\) the list doesn't show: CAbc123-blue_1/);

    const stale = scrapePage(document, NOW, { inlineFresh: false });
    assert.deepEqual(stale.warnings, []);
    assert.equal(stale.notes.length, 1);
  });

  it("reports what it read", () => {
    const { stats } = scrapePage(walletDom().window.document, NOW);
    assert.deepEqual(stats, {
      rows: 6, parsed: 6, failed: 0, duplicates: 0, inlineTransactions: 6, inlineFailed: 0, enriched: 6, inlineBlocks: "ds:0:- ds:1:6",
    });
  });
});

describe("oldestDate", () => {
  it("finds the earliest date or null", () => {
    assert.equal(oldestDate([{ date: "2026-12-03" }, { date: "2026-11-30" }, { date: "2026-12-01" }]), "2026-11-30");
    assert.equal(oldestDate([]), null);
  });
});

describe("expandHistory", () => {
  const firstPage = TRANSACTIONS.slice(0, 2);
  const options = { now: NOW, maxPages: 10, timeoutMs: 1000, log: silentLog };

  it("clicks View more until the condition is met", async () => {
    const { document } = walletDom({ transactions: firstPage }).window;
    serveMorePages(document, [TRANSACTIONS.slice(2, 4), TRANSACTIONS.slice(4)]);

    const result = await expandHistory(document, { ...options, shouldContinue: oldest => oldest > "2026-12-12" });
    assert.deepEqual(result, { pages: 1, stopped: "reached" });
    assert.equal(document.querySelectorAll('[data-id="transaction-item"]').length, 4);
  });

  it("stops when the button goes away", async () => {
    const { document } = walletDom({ transactions: firstPage }).window;
    serveMorePages(document, [TRANSACTIONS.slice(2)]);
    assert.deepEqual(await expandHistory(document, { ...options, shouldContinue: () => true }), { pages: 1, stopped: "no-button" });
  });

  it("stops at the page limit", async () => {
    const { document } = walletDom({ transactions: firstPage }).window;
    serveMorePages(document, [TRANSACTIONS.slice(2, 3), TRANSACTIONS.slice(3, 4), TRANSACTIONS.slice(4)]);
    assert.deepEqual(await expandHistory(document, { ...options, maxPages: 2, shouldContinue: () => true }), { pages: 2, stopped: "max-pages" });
  });

  it("gives up when nothing loads", async () => {
    const { document } = walletDom({ transactions: firstPage }).window;
    const result = await expandHistory(document, { ...options, timeoutMs: 50, shouldContinue: () => true });
    assert.deepEqual(result, { pages: 0, stopped: "timeout" });
  });
});
