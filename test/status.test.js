import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { summarizeRecords } from "../src/stats.js";
import { statusView } from "../src/status.js";

const NOW = new Date(2026, 11, 16, 12);
const base = { headline: "6 read · up to date", needsSetup: false, busy: null, lastSync: null, problem: null, session: { syncs: 0, written: 0, downloads: 0, lastDownload: null }, folder: "f", now: NOW, locale: "en-US" };

function lastSync(overrides = {}) {
  return {
    at: new Date(2026, 11, 16, 12).toISOString(),
    durationMs: 1234,
    expansion: { pages: 2, stopped: "reached" },
    stats: { rows: 3, parsed: 3, failed: 0, duplicates: 1, enriched: 2 },
    summary: summarizeRecords([
      { status: "pending", date: "2026-12-15", amount: "4.50", currency: "USD", direction: "debit", card: "Visa •••• 4242" },
      { status: "posted", date: "2026-12-10", amount: "10.00", currency: "EUR", direction: "debit", card: "Visa •••• 4242" },
    ]),
    result: { create: 1, update: 0, remove: 0, finalize: 0, unchanged: 2, madeFinal: 0, failed: [] },
    folderTotals: { total: 1, final: 0 },
    ...overrides,
  };
}

describe("statusView", () => {
  it("offers downloads first, and Homefolder second, before there is a Homefolder", () => {
    const view = statusView({ ...base, needsSetup: true });
    assert.deepEqual(view.actions.map(a => [a.id, !!a.primary]), [["download", true], ["fullDownload", false], ["connect", false], ["copy", false]]);
    assert.deepEqual(view.sections.map(s => s.title), ["Homefolder"]);
    assert.match(view.sections[0].notes[0], /^Not connected\./);
  });

  it("shows what was read without a Homefolder section when only reading", () => {
    const view = statusView({ ...base, needsSetup: true, lastSync: lastSync({ result: null, folderTotals: null }) });
    assert.deepEqual(view.sections.map(s => s.title), ["On this page", "Spending shown", "Homefolder"]);
    assert.equal(view.footer, "Last read 12:00 PM, took 1.2 s");
  });

  it("disables syncing and downloads while something runs", () => {
    const view = statusView({ ...base, busy: "Syncing" });
    assert.deepEqual(view.actions.map(a => [a.id, a.label, !!a.disabled]), [
      ["sync", "Syncing…", true], ["fullSync", "Sync full history", true], ["download", "Download JSON", true], ["copy", "Copy diagnostic report", false],
    ]);
    assert.equal(view.footer, "Syncing now");
  });

  it("names the last download", () => {
    const session = { ...base.session, downloads: 1, lastDownload: { filename: "google-wallet.2026-12-01_2026-12-15.json", count: 1, at: NOW.toISOString() } };
    assert.equal(statusView({ ...base, session }).footer, "Downloaded google-wallet.2026-12-01_2026-12-15.json (1 transaction) at 12:00 PM");
  });

  it("describes the page, the writes and the spending", () => {
    const view = statusView({ ...base, lastSync: lastSync(), session: { syncs: 1, written: 1 } });
    const [page, saved, spending] = view.sections;
    assert.deepEqual(page.notes, ["Dec 10 – Dec 15", "1 pending · 1 posted", "1 listed twice", "Loaded 2 more pages of history"]);
    assert.equal(saved.notes[0], "f holds 1 transaction, 0 final");
    assert.deepEqual(spending.tiles.map(t => `${t.label} ${t.value}`), ["spent (USD) $0.00", "pending (USD) $4.50", "spent (EUR) €10.00", "pending (EUR) €0.00"]);
    assert.equal(view.footer, "Last sync 12:00 PM, took 1.2 s · 1 sync and 1 write this visit");
  });

  it("marks failures in red", () => {
    const view = statusView({ ...base, lastSync: lastSync({ stats: { rows: 3, parsed: 2, failed: 1, duplicates: 0, enriched: 0 } }) });
    assert.equal(view.sections[0].tiles.find(t => t.label === "unreadable").tone, "bad");
    assert.equal(view.sections[0].tiles.find(t => t.label === "read").tone, null);
  });

  it("lists the first few problem lines and points to the report for the rest", () => {
    const problem = { stage: "read every row", message: "2 rows couldn't be read; 3 warnings", failures: [{ index: 1, message: "a" }, { index: 4, message: "b" }], warnings: ["w1", "w2", "w3"] };
    const view = statusView({ ...base, problem });
    assert.deepEqual(view.problem, {
      title: "Couldn't read every row",
      summary: "2 rows couldn't be read; 3 warnings",
      lines: ["Row 1: a", "Row 4: b", "w1", "w2", "…and 1 more in the diagnostic report"],
    });
    assert.equal(view.actions.find(a => a.id === "copy").primary, true);
  });

  it("prefers a problem's own title to one made from its stage", () => {
    const view = statusView({ ...base, problem: { stage: "check the page", title: "Something on the page looked wrong", message: "1 warning", warnings: ["w"] } });
    assert.equal(view.problem.title, "Something on the page looked wrong");
  });

  it("falls back to the broken assumption", () => {
    const view = statusView({ ...base, problem: { stage: "find rows", message: "none", assertion: "rows exist" } });
    assert.deepEqual(view.problem.lines, ["Expected: rows exist"]);
  });
});
