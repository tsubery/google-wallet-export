// Runs the built userscript, as a userscript manager would, in a Wallet-like page.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, describe, it } from "node:test";
import { JSDOM } from "jsdom";
import { buildUserscript } from "../scripts/build.js";
import { FakeHomefolder } from "./helpers/fake-homefolder.js";
import { NOW, PAGE_URL, TRANSACTIONS, walletPageHtml } from "./helpers/wallet-page.js";

const FOLDER = "finance/expenses/google-wallet";
let script;

before(async () => {
  script = await buildUserscript();
});

// Wallet enforces Trusted Types: HTML-string sinks throw. jsdom doesn't, so this does.
function enforceTrustedTypes(window) {
  const refuse = () => {
    throw new window.TypeError("Failed to set the 'innerHTML' property: This document requires 'TrustedHTML' assignment.");
  };
  for (const proto of [window.Element.prototype, window.ShadowRoot.prototype]) {
    Object.defineProperty(proto, "innerHTML", { set: refuse, configurable: true });
  }
  Object.defineProperty(window.Element.prototype, "outerHTML", { set: refuse, configurable: true });
  window.Element.prototype.insertAdjacentHTML = refuse;
  window.document.write = refuse;
}

function install(url, html, hf) {
  const dom = new JSDOM(html, { url, runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  enforceTrustedTypes(window);
  window.eval(`{
    const RealDate = Date;
    globalThis.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [${NOW.getTime()}])); }
      static now() { return ${NOW.getTime()}; }
    };
  }`);

  const connections = [];
  window.Homefolder = {
    async connectInstalled(origin, scriptId, options) {
      connections.push({ origin, scriptId, options: JSON.parse(JSON.stringify(options)) });
      return url.startsWith("https://homefolder.ai/") ? null : hf;
    },
  };
  const commands = {};
  const clipboard = [];
  const printed = [];
  window.GM = {
    info: { script: { name: "Google Wallet export", version: "9.9.9" }, scriptHandler: "Tampermonkey", version: "5.4" },
    registerMenuCommand(name, callback) {
      commands[name] = callback;
    },
    openInTab() {},
    setClipboard(text) {
      clipboard.push(text);
    },
  };
  window.console = { ...console, debug() {}, info() {}, warn() {}, error: (...args) => printed.push(args.join(" ")) };
  window.eval(script);
  return { window, connections, commands, clipboard, printed };
}

async function until(condition) {
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

describe("the built userscript", () => {
  it("has a complete metadata block", async () => {
    const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    const header = script.slice(0, script.indexOf("// ==/UserScript=="));
    assert.match(header, new RegExp(`^// @version +${version.replaceAll(".", "\\.")}$`, "m"));
    for (const line of [
      "@match        https://wallet.google.com/*",
      "@match        https://homefolder.ai/connect/google-wallet*",
      "@require      https://homefolder.ai/js/homefolder-v1.js",
      "@connect      homefolder.ai",
      "@grant        GM.xmlHttpRequest",
      "@grant        GM.registerMenuCommand",
    ]) {
      assert.ok(header.includes(line), line);
    }
  });

  it("asks for exactly the access it needs", async () => {
    const { connections } = install(PAGE_URL, walletPageHtml({ viewMore: false }), new FakeHomefolder(FOLDER));
    await until(() => connections.length === 1);
    assert.deepEqual(connections[0], {
      origin: "https://homefolder.ai",
      scriptId: "google-wallet",
      options: {
        scriptName: "Google Wallet export",
        permissions: [{ folder: FOLDER, scope: "exact", operations: ["list", "read", "create", "update"] }],
        log_level: "debug",
        logger: {},
      },
    });
  });

  it("syncs the Wallet page into Homefolder", async () => {
    const hf = new FakeHomefolder(FOLDER);
    install(PAGE_URL, walletPageHtml({ viewMore: false }), hf);
    await until(() => hf.files.size === TRANSACTIONS.length);

    assert.deepEqual(hf.content("2026-12-13.CGhi789-hotel3.json"), {
      amount: "1240.00",
      card: "Visa •••• 4242",
      card_ending: "4242",
      category: "Travel",
      category_id: "travel",
      currency: "USD",
      date: "2026-12-13",
      description: "HARBOR HOTEL SEATTLE WA",
      direction: "debit",
      id: "CGhi789-hotel3",
      merchant: "Harbor Hotel & Suites",
      status: "pending",
      transacted_at: "2026-12-13T22:45:00Z",
      url: "https://wallet.google.com/wallet/transactions/CGhi789-hotel3",
    });
    assert.equal(hf.files.get("2026-12-01.CPqr678-park_6.json").final, true);
  });

  it("copies a diagnostic report from the menu, with no transaction details in it", async () => {
    const hf = new FakeHomefolder(FOLDER);
    const { commands, clipboard } = install(PAGE_URL, walletPageHtml({ viewMore: false }), hf);
    await until(() => hf.files.size === TRANSACTIONS.length);

    await commands["Copy diagnostic report"]();
    const report = clipboard[0];
    assert.match(report, /^----- google-wallet-export diagnostic report -----\n/);
    const body = JSON.parse(report.split("\n").slice(1, -1).join("\n"));
    assert.equal(body.script, "Google Wallet export 9.9.9");
    assert.equal(body.manager, "Tampermonkey 5.4");
    assert.equal(body.problem, null);
    assert.equal(body.lastSync.result.create, TRANSACTIONS.length);
    assert.equal(body.page.rows, TRANSACTIONS.length);
    assert.ok(body.log.some(line => line.includes("sync done")));
    for (const t of TRANSACTIONS) {
      assert.ok(!report.includes(t.merchant), `report leaks ${t.merchant}`);
      assert.ok(!report.includes(t.amount), `report leaks ${t.amount}`);
    }
  });

  it("prints a report when Wallet's markup changes", async () => {
    const hf = new FakeHomefolder(FOLDER);
    const html = walletPageHtml({ viewMore: false }).replace(/aria-label="Corner Pharmacy[^"]*"/, 'aria-label="Corner Pharmacy · Dec 14 · $18.20"');
    const { printed } = install(PAGE_URL, html, hf);
    await until(() => printed.length > 0);

    assert.equal(hf.files.size, TRANSACTIONS.length - 1, "the other rows still sync");
    const body = JSON.parse(printed[0].split("\n").slice(2, -1).join("\n"));
    assert.equal(body.problem.stage, "read every row");
    assert.match(body.problem.failures[0].message, /link label reads/);
    assert.equal(body.problem.failures[0].details.label, "Xxxxxx Xxxxxxxx · Dec 99 · $99.99");
    assert.match(body.problem.failures[0].row, /^<div data-id="transaction-item">.*<a [^>]*aria-label="Xxxxxx Xxxxxxxx · Dec 99 · \$99\.99">/);
    assert.ok(!printed[0].includes("Pharmacy"));
  });

  it("downloads the transactions as JSON without a Homefolder", async () => {
    const { window, commands } = install(PAGE_URL, walletPageHtml({ viewMore: false }), null);
    await until(() => "Download JSON" in commands);
    const blobs = [];
    const clicks = [];
    window.URL.createObjectURL = blob => `blob:${blobs.push(blob)}`;
    window.URL.revokeObjectURL = () => {};
    window.HTMLAnchorElement.prototype.click = function () {
      clicks.push({ href: this.href, download: this.download });
    };

    await commands["Download JSON"]();
    assert.deepEqual(clicks, [{ href: "blob:1", download: "google-wallet.2026-12-01_2026-12-15.json" }]);
    const records = JSON.parse(await blobs[0].text());
    assert.equal(records.length, TRANSACTIONS.length);
    assert.deepEqual(Object.keys(records[0]).slice(0, 3), ["id", "status", "date"]);
    assert.equal(records.at(-1).merchant, "Blue Bottle Coffee");
  });

  it("leaves the setup page to the Homefolder client", async () => {
    const hf = new FakeHomefolder(FOLDER);
    const { window, connections } = install("https://homefolder.ai/connect/google-wallet?tenant=alice", "<!doctype html><body></body>", hf);
    await until(() => connections.length === 1);
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(hf.calls, []);
    assert.equal(window.document.body.children.length, 0);
  });
});
