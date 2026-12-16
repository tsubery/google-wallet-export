import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { recordFilename } from "../src/plan.js";
import { readFolder, writeRecords } from "../src/sync.js";
import { FakeHomefolder, silentLog } from "./helpers/fake-homefolder.js";

const FOLDER = "finance/expenses/google-wallet";
const TODAY = "2026-12-16";

function record(id, date, status = "posted", extra = {}) {
  return {
    id, status, date, merchant: "Cafe", amount: "4.50", currency: "USD", direction: "debit",
    card: "Visa •••• 4242", card_ending: "4242", url: `https://wallet.google.com/wallet/transactions/${id}`, ...extra,
  };
}

async function sync(hf, records, coverage = null) {
  const existing = await readFolder(hf, FOLDER, silentLog);
  return writeRecords({ hf, folder: FOLDER, records, existing, coverage, today: TODAY, finalizeAfterDays: 7, log: silentLog });
}

describe("readFolder", () => {
  it("reads provisional records and only lists final ones", async () => {
    const open = record("open", "2026-12-15", "pending");
    const done = record("done", "2026-12-01");
    const hf = new FakeHomefolder(FOLDER, {
      [recordFilename(open)]: { content: open },
      [recordFilename(done)]: { content: done, final: true },
      "README.md": { content: "not a record" },
    });

    const existing = await readFolder(hf, FOLDER, silentLog);
    assert.deepEqual(existing.get("open").content, open);
    assert.equal(existing.get("done").content, undefined);
    assert.equal(existing.get("done").final, true);
    assert.deepEqual(hf.calls.filter(c => c.tool === "read_document").map(c => c.filename), [recordFilename(open)]);
  });
});

describe("writeRecords", () => {
  it("creates records with their id as provenance", async () => {
    const hf = new FakeHomefolder(FOLDER);
    const result = await sync(hf, [record("aaaaaa", "2026-12-15", "pending"), record("bbbbbb", "2026-12-01")]);

    assert.deepEqual(result, { create: 2, update: 0, remove: 0, finalize: 0, unchanged: 0, madeFinal: 1, failed: [] });
    assert.deepEqual(hf.writes(), [
      { tool: "create_document", folder: FOLDER, filename: "2026-12-15.aaaaaa.json", final: false, exact_name: true, source_id: "aaaaaa" },
      { tool: "create_document", folder: FOLDER, filename: "2026-12-01.bbbbbb.json", final: true, exact_name: true, source_id: "bbbbbb" },
    ]);
    assert.deepEqual(hf.content("2026-12-15.aaaaaa.json"), record("aaaaaa", "2026-12-15", "pending"));
  });

  it("writes nothing on a repeat sync", async () => {
    const hf = new FakeHomefolder(FOLDER);
    const records = [record("aaaaaa", "2026-12-15", "pending"), record("bbbbbb", "2026-12-01")];
    await sync(hf, records);
    const writes = hf.writes().length;

    const result = await sync(hf, records, { from: "2026-12-01" });
    assert.equal(hf.writes().length, writes);
    assert.equal(result.unchanged, 2);
  });

  it("follows a charge from pending to posted to final", async () => {
    const hf = new FakeHomefolder(FOLDER);
    await sync(hf, [record("aaaaaa", "2026-12-10", "pending")]);
    await sync(hf, [record("aaaaaa", "2026-12-10", "posted")]);
    assert.equal(hf.files.get("2026-12-10.aaaaaa.json").final, false);

    const later = await writeRecords({
      hf, folder: FOLDER, records: [], existing: await readFolder(hf, FOLDER, silentLog), coverage: null,
      today: "2026-12-17", finalizeAfterDays: 7, log: silentLog,
    });
    assert.equal(later.finalize, 1);
    assert.equal(hf.files.get("2026-12-10.aaaaaa.json").final, true);
  });

  it("re-plans a write that raced another writer", async () => {
    const hf = new FakeHomefolder(FOLDER);
    await sync(hf, [record("aaaaaa", "2026-12-15", "pending")]);
    hf.beforeWrite = (tool, filename) => {
      hf.beforeWrite = null;
      hf.put(filename, { ...hf.content(filename), note: "added elsewhere" });
    };

    const result = await sync(hf, [record("aaaaaa", "2026-12-15", "posted")]);
    assert.deepEqual(result.failed, []);
    assert.equal(result.update, 1);
    assert.deepEqual(hf.content("2026-12-15.aaaaaa.json"), { ...record("aaaaaa", "2026-12-15", "posted"), note: "added elsewhere" });
  });

  it("stops when the other writer already made the record final", async () => {
    const hf = new FakeHomefolder(FOLDER);
    await sync(hf, [record("aaaaaa", "2026-12-15", "pending")]);
    hf.beforeWrite = (tool, filename) => {
      hf.beforeWrite = null;
      hf.put(filename, hf.content(filename), true);
    };

    const result = await sync(hf, [record("aaaaaa", "2026-12-15", "posted")]);
    assert.deepEqual(result, { create: 0, update: 0, remove: 0, finalize: 0, unchanged: 1, madeFinal: 0, failed: [] });
  });

  it("reports a failed write and carries on", async () => {
    const hf = new FakeHomefolder(FOLDER, { "2026-12-15.aaaaaa.json": { content: { other: "content" } } });
    // The listing misses aaaaaa.json, so creating it collides with the different content stored there.
    hf.list_documents = async () => ({ items: [], next_cursor: null });

    const result = await sync(hf, [record("aaaaaa", "2026-12-15", "pending"), record("bbbbbb", "2026-12-14", "pending")]);
    assert.deepEqual(result.failed, [{ id: "aaaaaa", filename: "2026-12-15.aaaaaa.json", type: "create", error: "name_conflict", assertion: undefined, details: undefined }]);
    assert.equal(result.create, 1);
  });

  it("refuses to write a malformed record and says which fields are wrong", async () => {
    const hf = new FakeHomefolder(FOLDER);
    const bad = { ...record("aaaaaa", "2026-12-15", "pending"), amount: "4.5", card: undefined };
    const result = await sync(hf, [bad, record("bbbbbb", "2026-12-14", "pending")]);

    assert.equal(result.create, 1);
    assert.equal(result.failed.length, 1);
    assert.equal(result.failed[0].assertion, undefined);
    assert.match(result.failed[0].error, /every required field/);
    assert.deepEqual(result.failed[0].details, { id: "aaaaaa", missing: ["card"], invalid: { amount: "string" } });
    assert.ok(!hf.files.has("2026-12-15.aaaaaa.json"));
  });

  it("flags a create result it doesn't recognize", async () => {
    const hf = new FakeHomefolder(FOLDER);
    hf.create_document = async () => ({ status: "queued" });
    const result = await sync(hf, [record("aaaaaa", "2026-12-15", "pending")]);
    assert.match(result.failed[0].error, /created, duplicate or accepted/);
    assert.deepEqual(result.failed[0].details, { filename: "2026-12-15.aaaaaa.json", status: "queued" });
  });

  it("refuses a listing without final flags", async () => {
    const hf = new FakeHomefolder(FOLDER);
    hf.list_documents = async () => ({ items: ["2026-12-15.aaaaaa.json"], next_cursor: null });
    await assert.rejects(readFolder(hf, FOLDER, silentLog), /filename and a final flag/);
  });

  it("refuses records that aren't JSON objects", async () => {
    const hf = new FakeHomefolder(FOLDER, { "2026-12-15.aaaaaa.json": { content: ["not", "an", "object"] } });
    await assert.rejects(readFolder(hf, FOLDER, silentLog), /a record is a JSON object/);
  });
});
