import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { AssertionError } from "../src/assert.js";
import { createLogger, serialize } from "../src/log.js";

function capture() {
  const lines = [];
  const sink = Object.fromEntries(["debug", "info", "warn", "error"].map(level => [level, (...args) => lines.push([level, ...args])]));
  return { lines, sink };
}

const clock = () => new Date("2026-12-16T12:34:56.789Z");

describe("createLogger", () => {
  it("prints at its level but keeps every level in the trail", () => {
    const { lines, sink } = capture();
    const log = createLogger({ tag: "t", level: "warn", sink, clock });
    log.debug("detail", { n: 1 });
    log.warn("odd");

    assert.deepEqual(lines, [["warn", "[t] odd"]]);
    assert.deepEqual(log.trail(), ['12:34:56.789 debug [t] detail {"n":1}', "12:34:56.789 warn  [t] odd"]);
  });

  it("keeps only the most recent entries", () => {
    const log = createLogger({ tag: "t", level: "silent", capacity: 2, clock });
    log.info("one");
    log.info("two");
    log.info("three");
    assert.deepEqual(log.trail().map(line => line.split(" ").pop()), ["two", "three"]);
  });

  it("shares the trail with re-tagged loggers", () => {
    const { lines, sink } = capture();
    const log = createLogger({ tag: "wallet-export", level: "debug", sink, clock });
    log.withTag(null).info("[homefolder] call", { tool: "list_documents" });
    assert.deepEqual(lines, [["info", "[homefolder] call", { tool: "list_documents" }]]);
    assert.match(log.trail()[0], /info {2}\[homefolder\] call {"tool":"list_documents"}$/);
  });

  it("rejects an unknown level", () => {
    assert.throws(() => createLogger({ tag: "t", level: "loud" }), /log level is one of/);
  });
});

describe("serialize", () => {
  it("spells out errors, including ones from another realm", () => {
    const error = new AssertionError("row has a link", { index: 3 });
    assert.equal(serialize({ error }), '{"error":{"name":"AssertionError","message":"row has a link","details":{"index":3}}}');

    const foreign = new JSDOM("", { runScripts: "outside-only" }).window.eval("new TypeError('boom')");
    assert.equal(serialize(foreign), '{"name":"TypeError","message":"boom"}');
  });

  it("cuts long strings and names DOM nodes", () => {
    const { document } = new JSDOM("<p></p>").window;
    const out = JSON.parse(serialize({ long: "x".repeat(1000), node: document.querySelector("p") }));
    assert.match(out.long, /^x{400}…\(1000 chars\)$/);
    assert.equal(out.node, "[P]");
  });
});
