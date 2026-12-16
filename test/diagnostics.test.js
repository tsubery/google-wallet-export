import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeProblem, formatReport, pageFingerprint } from "../src/diagnostics.js";
import { AssertionError } from "../src/assert.js";
import { redactText, rowSkeleton, shapeOf } from "../src/redact.js";
import { TRANSACTIONS, walletDom } from "./helpers/wallet-page.js";

const SIX_PER_EM = String.fromCodePoint(0x2006);

describe("redactText", () => {
  it("keeps the structure of a label and none of its content", () => {
    const label = `Blue Bottle on Dec 15, $4.50\n, Pending, Visa${SIX_PER_EM}ending in${SIX_PER_EM}4${SIX_PER_EM}2. Open to view more information on this transaction`;
    assert.equal(
      redactText(label),
      "Xxxx Xxxxxx on Dec 99, $9.99⏎, Pending, Visa⟨U+2006⟩ending in⟨U+2006⟩9⟨U+2006⟩9. Open to view more information on this transaction",
    );
  });

  it("masks accented and non-Latin words too", () => {
    assert.equal(redactText("Farmacia Vía Ñandú 東京"), "Xxxxxxxx Xxx Xxxxx xx");
  });
});

describe("shapeOf", () => {
  it("describes types and lengths, not values", () => {
    assert.deepEqual(shapeOf(["USD", 3, 950000000, null, [1, 2], { a: 1 }]), ["string(3)", "number", "number", "null", "array(2)", "object"]);
    assert.deepEqual(shapeOf({ a: ["x"] }, 2), { a: ["string(1)"] });
  });
});

describe("rowSkeleton", () => {
  it("keeps markup and selectors but hides ids, logos and text", () => {
    const { document } = walletDom().window;
    const hotel = document.querySelector('a[href$="CGhi789-hotel3"]').closest('[data-id="transaction-item"]');
    const skeleton = rowSkeleton(hotel);

    assert.match(skeleton, /^<div data-id="transaction-item">/);
    assert.match(skeleton, /href="\.\/transactions\/\{id: 14 chars\}"/);
    assert.match(skeleton, /<img role="presentation" src="\{image from encrypted-tbn1\.gstatic\.com\}">/);
    assert.match(skeleton, /<span class="hrfNe">\$9,999\.99<\/span>/);
    assert.ok(!skeleton.includes("Harbor"));
    assert.ok(!skeleton.includes("CGhi789"));
  });

  it("stops at its budget", () => {
    const { document } = walletDom().window;
    assert.ok(rowSkeleton(document.body, { left: 200 }).length <= 202);
  });
});

describe("pageFingerprint", () => {
  it("counts what each selector finds", () => {
    const fingerprint = pageFingerprint(walletDom().window.document);
    assert.equal(fingerprint.rows, TRANSACTIONS.length);
    assert.equal(fingerprint.rowsWithDetailsLink, TRANSACTIONS.length);
    assert.equal(fingerprint.detailsLinksAnywhere, TRANSACTIONS.length);
    assert.equal(fingerprint.viewMoreButton, true);
    assert.equal(fingerprint.inlineTransactions, TRANSACTIONS.length);
    assert.deepEqual(fingerprint.inlineBlocks.map(b => [b.key, b.holdsTransactions]), [["ds:0", false], ["ds:1", true]]);
    assert.match(fingerprint.sampleRow, /^<div data-id="transaction-item">/);
  });

  it("shows a renamed row marker as rows: 0 with the links still there", () => {
    const { document } = walletDom().window;
    for (const row of document.querySelectorAll('[data-id="transaction-item"]')) row.setAttribute("data-id", "txn-row");
    const fingerprint = pageFingerprint(document);
    assert.equal(fingerprint.rows, 0);
    assert.equal(fingerprint.detailsLinksAnywhere, TRANSACTIONS.length);
    assert.match(fingerprint.sampleRow, /^<li jsname="OXQu7e"><div data-id="txn-row">/);
  });
});

describe("describeProblem and formatReport", () => {
  it("produces a pasteable block with the problem first", () => {
    const problem = describeProblem("read transactions", new AssertionError("row has a link", { index: 2 }));
    assert.deepEqual(problem, { stage: "read transactions", name: "AssertionError", message: "row has a link", details: { index: 2 } });

    const report = formatReport({ environment: { script: "x 1.0" }, problem, fingerprint: { rows: 0 }, trail: ["a"] });
    const lines = report.split("\n");
    assert.equal(lines[0], "----- google-wallet-export diagnostic report -----");
    assert.equal(lines.at(-1), "----- end of report -----");
    assert.deepEqual(JSON.parse(lines.slice(1, -1).join("\n")), { script: "x 1.0", problem, lastSync: null, page: { rows: 0 }, log: ["a"] });
  });
});
