import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { exportFile, saveFile } from "../src/export.js";

const record = (id, date, extra = {}) => ({
  id, status: "posted", date, merchant: "Shop", amount: "1.00", currency: "USD", direction: "debit",
  card: "Visa •••• 4242", card_ending: "4242", url: `https://wallet.google.com/wallet/transactions/${id}`, ...extra,
});

describe("exportFile", () => {
  it("lists the records oldest first, named after the days they span", () => {
    const file = exportFile([
      record("CBbbbbb", "2026-12-15"),
      record("CAaaaaa", "2026-12-01", { transacted_at: "2026-12-01T10:00:00Z" }),
      record("CCccccc", "2026-12-01", { transacted_at: "2026-12-01T09:00:00Z" }),
    ], { prefix: "google-wallet" });
    assert.equal(file.filename, "google-wallet.2026-12-01_2026-12-15.json");
    assert.deepEqual(JSON.parse(file.text).map(r => r.id), ["CCccccc", "CAaaaaa", "CBbbbbb"]);
    assert.equal(file.count, 3);
  });

  it("writes indented JSON with fields in schema order and a final newline", () => {
    const { url, ...rest } = record("CAaaaaa", "2026-12-01");
    const { text } = exportFile([{ url, ...rest }], { prefix: "p" });
    assert.ok(text.startsWith('[\n  {\n    "id": "CAaaaaa",\n    "status": "posted",'));
    assert.ok(text.endsWith(`"url": "${url}"\n  }\n]\n`));
  });

  it("names a single day once", () => {
    assert.equal(exportFile([record("CAaaaaa", "2026-12-01")], { prefix: "p" }).filename, "p.2026-12-01.json");
  });

  it("refuses an empty or malformed export", () => {
    assert.throws(() => exportFile([], { prefix: "p" }), { name: "AssertionError", message: "there are transactions to export" });
    assert.throws(() => exportFile([record("CAaaaaa", "Dec 1")], { prefix: "p" }), { name: "AssertionError" });
  });
});

describe("saveFile", () => {
  it("clicks a temporary download link to a JSON blob, then releases it", async () => {
    const { window } = new JSDOM("<!doctype html><body></body>", { url: "https://wallet.google.com/" });
    const blobs = new Map();
    const revoked = [];
    const clicks = [];
    window.URL.createObjectURL = blob => {
      blobs.set("blob:1", blob);
      return "blob:1";
    };
    window.URL.revokeObjectURL = url => revoked.push(url);
    window.HTMLAnchorElement.prototype.click = function () {
      clicks.push({ href: this.href, download: this.download, attached: this.isConnected });
    };
    const timers = [];
    window.setTimeout = (fn, ms) => timers.push({ fn, ms });

    saveFile(window, "google-wallet.2026-12-01.json", "[]\n");

    assert.deepEqual(clicks, [{ href: "blob:1", download: "google-wallet.2026-12-01.json", attached: true }]);
    assert.equal(window.document.querySelector("a"), null, "the link is removed");
    assert.equal(blobs.get("blob:1").type, "application/json");
    assert.equal(await blobs.get("blob:1").text(), "[]\n");
    assert.deepEqual(revoked, []);
    timers[0].fn();
    assert.deepEqual(revoked, ["blob:1"]);
  });
});
