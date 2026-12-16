import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { CONFIG } from "../src/config.js";
import { FakeHomefolder, HomefolderError, quietLog } from "./helpers/fake-homefolder.js";
import { NOW, TRANSACTIONS, serveMorePages, walletDom } from "./helpers/wallet-page.js";

const SETUP_URL = "https://homefolder.ai/connect/google-wallet";
const config = { ...CONFIG, debounceMs: 20, viewMoreTimeoutMs: 1000 };

function fakeGm() {
  return {
    commands: {},
    opened: [],
    registerMenuCommand(name, callback) {
      this.commands[name] = callback;
    },
    openInTab(url) {
      this.opened.push(url);
    },
  };
}

function setup({ page = {}, url, hf = new FakeHomefolder(config.folder), files, settings } = {}) {
  const { window } = walletDom(page, url ? { url } : {});
  if (files) for (const [name, content] of Object.entries(files)) hf.put(name, content);
  const gm = fakeGm();
  const printed = [];
  const downloads = [];
  const app = createApp({
    hf, window, gm, config: { ...config, ...settings }, setupUrl: SETUP_URL, log: quietLog(), clock: () => NOW,
    printReport: text => printed.push(text),
    saveFile: (_window, filename, text) => downloads.push({ filename, records: JSON.parse(text) }),
  });
  return { app, hf, gm, window, printed, downloads, document: window.document };
}

const until = async (condition, ms = 2000) => {
  const deadline = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};

describe("app", () => {
  it("saves every transaction on the page and says so", async () => {
    const { app, hf, gm } = setup({ page: { viewMore: false } });
    await app.start();

    assert.deepEqual([...hf.files.keys()], [
      "2026-12-15.CAbc123-blue_1.json",
      "2026-12-14.CDef456-pharm2.json",
      "2026-12-13.CGhi789-hotel3.json",
      "2026-12-12.CJkl012-main_4.json",
      "2026-12-08.CMno345-groc_5.json",
      "2026-12-01.CPqr678-park_6.json",
    ]);
    assert.equal(hf.files.get("2026-12-01.CPqr678-park_6.json").final, true);
    assert.equal(hf.files.get("2026-12-15.CAbc123-blue_1.json").final, false);
    assert.equal(app.badge.state.state, "ok");
    assert.equal(app.badge.state.message, "6 read · 6 new");
    assert.deepEqual(Object.keys(gm.commands), ["Sync now", "Sync full history", "Download JSON", "Download full history as JSON", "Copy diagnostic report"]);
  });

  it("reports an unchanged page as up to date", async () => {
    const { app } = setup({ page: { viewMore: false } });
    await app.start();
    await app.sync({ force: true });
    assert.equal(app.badge.state.message, "6 read · up to date");
  });

  it("loads older pages until it reaches a stored day", async () => {
    const { app, hf, document } = setup({
      page: { transactions: TRANSACTIONS.slice(0, 2) },
      files: { "2026-12-12.CJkl012-main_4.json": { id: "CJkl012-main_4", status: "posted", date: "2026-12-12" } },
    });
    serveMorePages(document, [TRANSACTIONS.slice(2, 4), TRANSACTIONS.slice(4)]);
    await app.start();

    assert.equal(document.querySelectorAll('[data-id="transaction-item"]').length, 4);
    assert.ok(hf.files.has("2026-12-13.CGhi789-hotel3.json"));
    assert.ok(!hf.files.has("2026-12-08.CMno345-groc_5.json"));
  });

  it("loads everything on Sync full history", async () => {
    const { app, hf, gm, document } = setup({ page: { transactions: TRANSACTIONS.slice(0, 2) }, settings: { autoExpandPages: 1 } });
    serveMorePages(document, [TRANSACTIONS.slice(2, 3), TRANSACTIONS.slice(3, 4), TRANSACTIONS.slice(4)]);
    await app.start();
    assert.equal(hf.files.size, 3, "an ordinary first sync stops after autoExpandPages");

    await gm.commands["Sync full history"]();
    assert.equal(hf.files.size, TRANSACTIONS.length);
    assert.equal(document.querySelector('[role="button"]'), null);
  });

  it("syncs again when Wallet updates the list", async () => {
    const { app, hf, document } = setup({ page: { viewMore: false } });
    await app.start();

    const link = document.querySelector('a[href$="CAbc123-blue_1"]');
    link.setAttribute("aria-label", link.getAttribute("aria-label").replace("Pending, ", ""));
    link.closest("li").replaceWith(link.closest("li").cloneNode(true));
    await until(() => hf.content("2026-12-15.CAbc123-blue_1.json").status === "posted");
    assert.equal(app.badge.state.message, "6 read · 1 updated");
  });

  it("marks a pending charge that disappeared as removed", async () => {
    const { app, hf, document } = setup({ page: { viewMore: false } });
    await app.start();

    document.querySelector('a[href$="CDef456-pharm2"]').closest("li").remove();
    await until(() => hf.content("2026-12-14.CDef456-pharm2.json").status === "removed");
    assert.equal(app.badge.state.message, "5 read · 1 removed");
  });

  it("reads the page without Homefolder and offers it as JSON", async () => {
    const { app, gm, downloads } = setup({ hf: null, page: { viewMore: false } });
    await app.start();
    assert.equal(app.badge.state.state, "ok");
    assert.equal(app.badge.state.message, "6 read · ready to download");
    assert.deepEqual(Object.keys(gm.commands), ["Connect Homefolder", "Download JSON", "Download full history as JSON", "Copy diagnostic report"]);
    assert.deepEqual(downloads, [], "nothing is downloaded until asked");

    app.badge.open();
    const text = app.badge.state.panelText;
    for (const expected of [
      "6 rows 6 read 0 unreadable",
      "Spending shown $101.13 spent",
      "Homefolder Not connected. Connect it to sync these transactions automatically",
      "Download JSON Download full history Connect Homefolder Copy diagnostic report",
      "Last read 12:00 PM",
    ]) {
      assert.ok(text.includes(expected), `panel lacks "${expected}":\n${text}`);
    }
    assert.ok(!text.includes("Saved to Homefolder"));

    assert.ok(app.badge.press("download"));
    await until(() => downloads.length === 1);
    const [{ filename, records }] = downloads;
    assert.equal(filename, "google-wallet.2026-12-01_2026-12-15.json");
    assert.deepEqual(records.map(r => r.id), ["CPqr678-park_6", "CMno345-groc_5", "CJkl012-main_4", "CGhi789-hotel3", "CDef456-pharm2", "CAbc123-blue_1"]);
    assert.equal(app.badge.state.message, "Downloaded 6 transactions");
    assert.match(app.badge.state.panelText, /Downloaded google-wallet\.2026-12-01_2026-12-15\.json \(6 transactions\) at 12:00 PM/);

    assert.ok(app.badge.press("connect"));
    assert.deepEqual(gm.opened, [SETUP_URL]);
  });

  it("downloads the full history after loading every older page", async () => {
    const { app, document, downloads } = setup({ hf: null, page: { transactions: TRANSACTIONS.slice(0, 2) } });
    serveMorePages(document, [TRANSACTIONS.slice(2, 4), TRANSACTIONS.slice(4)]);
    await app.start();
    assert.equal(app.badge.state.message, "2 read · ready to download", "an ordinary read clicks nothing");

    await app.download({ fullHistory: true });
    assert.equal(downloads.length, 1);
    assert.equal(downloads[0].filename, "google-wallet.2026-12-01_2026-12-15.json");
    assert.equal(downloads[0].records.length, 6);
  });

  it("leaves unreadable rows out of a download and says so", async () => {
    const { app, document, downloads } = setup({ hf: null, page: { viewMore: false } });
    document.querySelectorAll("a")[1].setAttribute("aria-label", "something else");
    await app.start();
    await app.download();

    assert.equal(downloads[0].records.length, 5);
    assert.equal(app.badge.state.state, "warning");
    assert.equal(app.badge.state.message, "Downloaded 5 transactions · 1 unreadable · click for details");
    app.badge.open();
    assert.match(app.badge.state.panelText, /1 row couldn't be read and was left out of the download/);
  });

  it("reports a download that fails", async () => {
    const { window } = walletDom({ viewMore: false });
    const printed = [];
    const app = createApp({
      hf: null, window, gm: fakeGm(), config, setupUrl: SETUP_URL, log: quietLog(), clock: () => NOW, printReport: text => printed.push(text),
      saveFile: () => {
        throw new Error("downloads blocked");
      },
    });
    await app.start();
    await app.download();
    assert.equal(app.badge.state.state, "error");
    assert.equal(app.badge.state.message, "Download failed · click for details");
    assert.match(printed.at(-1), /"stage": "prepare the download"/);
  });

  it("downloads from a connected page too, after the sync running ahead of it", async () => {
    const { app, hf, downloads } = setup({ page: { viewMore: false } });
    const started = app.start();
    const downloaded = app.download();
    await Promise.all([started, downloaded]);
    assert.equal(hf.files.size, 6);
    assert.equal(downloads[0].records.length, 6);
  });

  it("syncs from the panel once connected", async () => {
    const { app, hf } = setup({ page: { viewMore: false } });
    await app.start();
    const lists = () => hf.calls.filter(call => call.tool === "list_documents").length;
    assert.equal(lists(), 1);

    assert.ok(app.badge.press("sync"));
    await until(() => lists() === 2);
  });

  it("shows what it read and saved in the panel", async () => {
    const { app } = setup({ page: { viewMore: false } });
    await app.start();
    app.badge.open();
    const text = app.badge.state.panelText;
    assert.doesNotMatch(text, /\b(null|undefined|NaN)\b/);

    for (const expected of [
      "6 read · 6 new",
      "6 rows 6 read 0 unreadable 6 with full details",
      "Dec 1 – Dec 15",
      "3 pending · 3 posted",
      "Saved to Homefolder 6 new 0 updated 0 removed 2 made final 0 unchanged 0 failed",
      "finance/expenses/google-wallet holds 6 transactions, 2 final",
      "Spending shown $101.13 spent $1,262.70 pending",
      "Visa •••• 4242 × 5 · Mastercard •••• 5454 × 1",
      "Sync now Sync full history Download JSON Copy diagnostic report",
      "1 sync and 6 writes this visit",
    ]) {
      assert.ok(text.includes(expected), `panel lacks "${expected}":\n${text}`);
    }
  });

  it("explains a problem in the panel", async () => {
    const { app, document } = setup({ page: { viewMore: false } });
    document.querySelectorAll("a")[1].setAttribute("aria-label", "something else");
    await app.start();

    assert.equal(app.badge.state.state, "warning");
    assert.equal(app.badge.state.message, "5 read · 5 new · 1 unreadable · click for details");
    app.badge.open();
    assert.match(app.badge.state.panelText, /Couldn't read every row 1 row couldn't be read and was not saved Row 1: link label reads/);
  });

  it("closes the panel on Escape and on a click elsewhere", async () => {
    const { app, window, document } = setup({ page: { viewMore: false } });
    await app.start();
    app.badge.open();
    document.body.lastElementChild.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    assert.equal(app.badge.state.open, false);

    app.badge.open();
    document.querySelector("main").dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true, composed: true }));
    assert.equal(app.badge.state.open, false);
  });

  it("hides on a details page and comes back with the list", async () => {
    const { app, window } = setup({ page: { viewMore: false } });
    await app.start();
    window.history.pushState({}, "", "/wallet/plaid/transactions/CAbc123-blue_1");
    await app.sync();
    assert.equal(app.badge.state, null);

    window.history.pushState({}, "", "/wallet/plaid/transactions");
    await app.sync();
    assert.equal(app.badge.state.message, "6 read · 6 new");
  });

  it("reports a transactions page that stays empty", async () => {
    const { app, printed } = setup({ page: { transactions: [] }, settings: { emptyPageTimeoutMs: 60 } });
    await app.start();
    assert.equal(app.badge.state, null, "an empty list right after load is normal");

    await until(() => app.badge.state);
    assert.equal(app.badge.state.state, "warning");
    assert.equal(app.badge.state.message, "No transactions found on this page · click for details");
    assert.equal(printed.length, 1);
    assert.match(printed[0], /"assertion": "the list has rows matching \[data-id=\\"transaction-item\\"\]"/);
  });

  it("prints each distinct problem once and copies the report on click", async () => {
    const hf = new FakeHomefolder(config.folder);
    hf.list_documents = async () => {
      throw new HomefolderError("rate_limited");
    };
    const { app, gm, printed } = setup({ hf, page: { viewMore: false } });
    gm.setClipboard = text => (gm.copied = text);
    await app.start();
    await app.sync({ force: true });
    assert.equal(printed.length, 1, "the same problem twice is printed once");

    assert.ok(app.badge.press("copy"));
    await until(() => gm.copied);
    const body = JSON.parse(gm.copied.split("\n").slice(1, -1).join("\n"));
    assert.equal(body.problem.stage, "read Homefolder folder");
    assert.equal(body.problem.message, "rate_limited");
    assert.equal(body.page.rows, TRANSACTIONS.length);
    assert.equal(app.badge.state.message, "Diagnostic report copied");
  });

  it("stays out of the way on other Wallet pages", async () => {
    const { app, hf } = setup({ url: "https://wallet.google.com/wallet/home" });
    await app.start();
    assert.equal(app.badge.state, null);
    assert.deepEqual(hf.calls, []);
  });

  it("explains Homefolder errors", async () => {
    const hf = new FakeHomefolder(config.folder);
    hf.list_documents = async () => {
      throw new HomefolderError("forbidden");
    };
    const { app } = setup({ hf, page: { viewMore: false } });
    await app.start();
    assert.deepEqual(app.badge.state, {
      state: "error",
      message: `Homefolder denied access to ${config.folder} · click for details`,
      title: "read Homefolder folder: forbidden\nclick for details",
      open: false,
      panelText: null,
    });
  });

  it("falls back to reading only, and points to setup, when the token is missing", async () => {
    const hf = new FakeHomefolder(config.folder);
    hf.list_documents = async () => {
      throw new HomefolderError("permission_required");
    };
    const { app, gm } = setup({ hf, page: { viewMore: false } });
    await app.start();
    await until(() => app.badge.state.message === "6 read · ready to download");
    app.badge.open();
    assert.match(app.badge.state.panelText, /Download JSON Download full history Connect Homefolder/);
    assert.ok(app.badge.press("connect"));
    assert.deepEqual(gm.opened, [SETUP_URL]);
  });

  it("runs one sync at a time and folds requests made meanwhile into one more", async () => {
    const hf = new FakeHomefolder(config.folder);
    const list = hf.list_documents.bind(hf);
    let lists = 0;
    hf.list_documents = async args => {
      lists++;
      await new Promise(resolve => setTimeout(resolve, 30));
      return list(args);
    };
    const { app } = setup({ hf, page: { viewMore: false } });
    await Promise.all([app.start(), app.sync({ force: true }), app.sync({ force: true }), app.sync({ force: true })]);
    await until(() => lists === 2);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(lists, 2);
  });
});
