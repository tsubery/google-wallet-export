import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indexDocuments, isSettled, planSync, recordFilename, summarize } from "../src/plan.js";

const TODAY = "2026-12-16";
const DAYS = 7;

function record(id, date, status = "posted", extra = {}) {
  return { id, status, date, merchant: `Merchant ${id}`, amount: "1.00", currency: "USD", direction: "debit", ...extra };
}

function stored(content, { final = false, revision = `rev-${content.id}` } = {}) {
  return { filename: recordFilename(content), date: content.date, revision, final, content: final ? undefined : content };
}

function plan(records, docs = [], coverage = null) {
  const existing = new Map(docs.map(doc => [doc.filename.split(".")[1], doc]));
  return planSync({ records, existing, coverage, today: TODAY, finalizeAfterDays: DAYS });
}

describe("recordFilename and indexDocuments", () => {
  it("names records <date>.<id>.json and indexes them back by id", () => {
    assert.equal(recordFilename(record("CAbc-1_x", "2026-12-15")), "2026-12-15.CAbc-1_x.json");

    const { byId, ignored } = indexDocuments([
      { filename: "2026-12-15.CAbc-1_x.json", revision: "r1", final: false },
      { filename: "2026-12-01.CDef-2.json", revision: "r2", final: true },
      { filename: "notes.json", revision: "r3", final: false },
      { filename: "2026-12-20.CAbc-1_x.json", revision: "r4", final: false },
    ]);
    assert.deepEqual(byId.get("CAbc-1_x"), { filename: "2026-12-15.CAbc-1_x.json", date: "2026-12-15", revision: "r1", final: false });
    assert.equal(byId.get("CDef-2").final, true);
    assert.deepEqual(ignored, ["notes.json", "2026-12-20.CAbc-1_x.json"]);
  });
});

describe("isSettled", () => {
  it("settles posted transactions once they are old enough", () => {
    assert.ok(isSettled(record("a", "2026-12-09"), TODAY, DAYS));
    assert.ok(!isSettled(record("a", "2026-12-10"), TODAY, DAYS));
    assert.ok(!isSettled(record("a", "2026-11-01", "pending"), TODAY, DAYS));
    assert.ok(!isSettled(record("a", "2026-11-01", "removed"), TODAY, DAYS));
  });
});

describe("planSync", () => {
  it("creates new transactions, final only when settled", () => {
    const actions = plan([record("new", "2026-12-15", "pending"), record("old", "2026-12-01")]);
    assert.deepEqual(actions.map(a => [a.type, a.filename, a.final]), [
      ["create", "2026-12-15.new.json", false],
      ["create", "2026-12-01.old.json", true],
    ]);
  });

  it("leaves final and identical records alone", () => {
    const same = record("same", "2026-12-14", "pending");
    const done = record("done", "2026-12-01");
    const actions = plan([same, done], [stored(same), stored(done, { final: true })]);
    assert.deepEqual(actions.map(a => a.type), ["unchanged", "unchanged"]);
  });

  it("updates a pending charge that posted", () => {
    const before = record("tx", "2026-12-14", "pending");
    const [action] = plan([{ ...before, status: "posted" }], [stored(before)]);
    assert.equal(action.type, "update");
    assert.equal(action.revision, "rev-tx");
    assert.equal(action.content.status, "posted");
    assert.equal(action.final, false);
  });

  it("keeps details only the full page load showed", () => {
    const rich = record("tx", "2026-12-14", "pending", { description: "BANK TEXT", transacted_at: "2026-12-14T10:00:00Z" });
    const plain = record("tx", "2026-12-14", "posted");
    const [action] = plan([plain], [stored(rich)]);
    assert.equal(action.content.description, "BANK TEXT");
    assert.equal(action.content.transacted_at, "2026-12-14T10:00:00Z");
    assert.equal(action.content.status, "posted");
    assert.deepEqual(Object.keys(action.content).slice(0, 4), ["id", "status", "date", "transacted_at"]);
  });

  it("finalizes settled records, listed or not", () => {
    const listed = record("listed", "2026-12-05");
    const offPage = record("offpage", "2026-11-20");
    const actions = plan([listed], [stored(listed), stored(offPage)], { from: "2026-12-01" });
    assert.deepEqual(actions.map(a => [a.type, a.id]), [["finalize", "listed"], ["finalize", "offpage"]]);
  });

  it("writes final in the same update when a change settles a record", () => {
    const before = record("tx", "2026-12-01", "pending");
    const [action] = plan([{ ...before, status: "posted" }], [stored(before)]);
    assert.deepEqual([action.type, action.final], ["update", true]);
  });

  it("marks records the page should show but doesn't as removed", () => {
    const dropped = record("dropped", "2026-12-14", "pending");
    const boundary = record("boundary", "2026-12-10", "pending");
    const older = record("older", "2026-12-02", "pending");
    const shown = record("shown", "2026-12-10", "pending");
    const actions = plan([shown], [stored(shown), stored(dropped), stored(boundary), stored(older)], { from: "2026-12-10" });
    const byId = Object.fromEntries(actions.map(a => [a.id, a]));
    assert.equal(byId.dropped.type, "remove");
    assert.equal(byId.dropped.content.status, "removed");
    assert.equal(byId.dropped.final, false, "a removed record can come back");
    assert.equal(byId.boundary.type, "unchanged", "the oldest day shown may be partial");
    assert.equal(byId.older.type, "unchanged");
  });

  it("removes nothing without coverage", () => {
    const missing = record("missing", "2026-12-14", "pending");
    assert.deepEqual(plan([], [stored(missing)], null).map(a => a.type), ["unchanged"]);
  });

  it("restores a removed record that reappears", () => {
    const removed = record("back", "2026-12-14", "removed");
    const [action] = plan([record("back", "2026-12-14", "pending")], [stored(removed)], { from: "2026-12-01" });
    assert.equal(action.type, "update");
    assert.equal(action.content.status, "pending");
  });

  it("keeps a record's filename when its date changes", () => {
    const before = record("tx", "2026-12-13", "pending");
    const [action] = plan([record("tx", "2026-12-14")], [stored(before)]);
    assert.equal(action.filename, "2026-12-13.tx.json");
    assert.equal(action.content.date, "2026-12-14");
  });

  it("refuses a plan that would handle a transaction twice", () => {
    const twice = record("tx", "2026-12-14", "pending");
    assert.throws(() => plan([twice, twice]), /exactly one action/);
  });

  it("counts actions by type", () => {
    assert.deepEqual(summarize([{ type: "create" }, { type: "create" }, { type: "finalize" }]), {
      create: 2, update: 0, remove: 0, finalize: 1, unchanged: 0,
    });
  });
});
