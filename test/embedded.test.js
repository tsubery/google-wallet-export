import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeTransactionRecord, embeddedTransactions, extractDataBlocks } from "../src/embedded.js";
import { TRANSACTIONS, inlineRecord, inlineScript, transaction } from "./helpers/wallet-page.js";

describe("extractDataBlocks", () => {
  it("reads data as Wallet serves it, without running it", () => {
    const blocks = extractDataBlocks([inlineScript([["id"]]), "console.log('unrelated')"]);
    assert.deepEqual(blocks, [{ key: "ds:1", data: [[["id"]], [[null, "cursor"], "GgIQBA=="]] }]);
  });

  it("reads pretty-printed data with trailing commas", () => {
    const records = TRANSACTIONS.map(inlineRecord);
    const [block] = extractDataBlocks([inlineScript(records, { pretty: true })]);
    assert.deepEqual(block.data[0], records);
  });

  it("is not fooled by brackets and quotes inside strings", () => {
    const text = `AF_initDataCallback({key: 'ds:2', data:[["a]b", "c\\"],", "[,]"], 1], sideChannel: {}});`;
    assert.deepEqual(extractDataBlocks([text]), [{ key: "ds:2", data: [["a]b", 'c"],', "[,]"], 1] }]);
  });

  it("skips scripts whose data never closes or isn't JSON", () => {
    assert.deepEqual(extractDataBlocks(["AF_initDataCallback({key: 'ds:3', data:[[1, 2"]), []);
    assert.deepEqual(extractDataBlocks(["AF_initDataCallback({key: 'ds:4', data:[foo]})"]), []);
  });
});

describe("decodeTransactionRecord", () => {
  it("decodes the fields the list doesn't show", () => {
    assert.deepEqual(decodeTransactionRecord(inlineRecord(transaction("CAbc123-blue_1"))), {
      id: "CAbc123-blue_1",
      amount: "4.50",
      currency: "USD",
      merchant: "Blue Bottle Coffee",
      transactedAt: "2026-12-15T15:30:00Z",
      status: "pending",
      description: "BLUE BOTTLE COFFEE SAN FRANCISCO CA",
      location: { address: "1 Ferry Building, San Francisco, CA", latitude: 37.7955, longitude: -122.3937 },
      category: { id: "food_drink", label: "Food & drink" },
      cardName: "Visa •••• 4242",
    });
  });

  it("leaves out a location Wallet doesn't know", () => {
    const decoded = decodeTransactionRecord(inlineRecord(transaction("CMno345-groc_5")));
    assert.equal(decoded.location, null);
    assert.equal(decoded.status, "posted");
    assert.equal(decoded.amount, "57.03");
  });

  it("maps unknown status codes to null rather than guessing", () => {
    const record = inlineRecord(transaction("CMno345-groc_5"));
    record[5] = 7;
    assert.equal(decodeTransactionRecord(record).status, null);
  });

  it("rejects records whose layout changed", () => {
    const valid = () => inlineRecord(transaction("CAbc123-blue_1"));
    const broken = [
      [r => (r[1] = ["usd", 1]), /currency, units, nanos/],
      [r => (r[2] = "Blue Bottle"), /merchant name/],
      [r => (r[3] = ["2026-12-15"]), /epoch seconds/],
      [r => (r[4] = null), /card name/],
      [r => (r[1] = ["USD", -4, 0]), /units/],
    ];
    for (const [edit, message] of broken) {
      const record = valid();
      edit(record);
      assert.throws(() => decodeTransactionRecord(record), message);
    }
  });
});

describe("embeddedTransactions", () => {
  it("collects transactions from whichever block holds them", () => {
    const scripts = ["AF_initDataCallback({key: 'ds:0', data:[[[2],[4]]]});", inlineScript(TRANSACTIONS.map(inlineRecord))];
    const { transactions, failures } = embeddedTransactions(scripts);
    assert.deepEqual([...transactions.keys()], TRANSACTIONS.map(t => t.id));
    assert.deepEqual(failures, []);
  });

  it("reports a record it can't decode and keeps the others", () => {
    const records = TRANSACTIONS.map(inlineRecord);
    records[2][3] = [null];
    const { transactions, failures } = embeddedTransactions([inlineScript(records)]);
    assert.equal(transactions.size, TRANSACTIONS.length - 1);
    assert.equal(failures[0].id, records[2][0]);
  });
});
