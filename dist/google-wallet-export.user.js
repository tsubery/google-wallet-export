// ==UserScript==
// @name         Google Wallet export
// @namespace    https://github.com/tsubery/google-wallet-export
// @version      2.0.0
// @description  Exports the card transactions Google Wallet shows (via Plaid) as JSON downloads, or syncs them to your Homefolder.
// @author       Gal Tsubery
// @license      MIT
// @homepageURL  https://github.com/tsubery/google-wallet-export
// @supportURL   https://github.com/tsubery/google-wallet-export/issues
// @downloadURL  https://github.com/tsubery/google-wallet-export/raw/main/dist/google-wallet-export.user.js
// @updateURL    https://github.com/tsubery/google-wallet-export/raw/main/dist/google-wallet-export.user.js
// @match        https://wallet.google.com/*
// @match        https://homefolder.ai/connect/google-wallet*
// @require      https://homefolder.ai/js/homefolder-v1.js
// @connect      homefolder.ai
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.openInTab
// @grant        GM.registerMenuCommand
// @grant        GM.setClipboard
// @run-at       document-idle
// @noframes
// ==/UserScript==

(() => {
  // src/badge.js
  var STYLE = `
  :host { all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
    --bg: #fff; --fg: #202124; --muted: #5f6368; --line: #dadce0; --hover: #f1f3f4; --accent: #1a73e8;
    --good: #188038; --bad: #d93025; --warn: #b06000; --warn-bg: #fef7e0; --bad-bg: #fce8e6;
    font: 400 13px/18px "Google Sans Text", Roboto, Arial, sans-serif; color: var(--fg); }
  @media (prefers-color-scheme: dark) {
    :host { --bg: #2d2e31; --fg: #e8eaed; --muted: #9aa0a6; --line: #5f6368; --hover: #3c4043; --accent: #8ab4f8;
      --good: #81c995; --bad: #f28b82; --warn: #fdd663; --warn-bg: #42391b; --bad-bg: #4a2523; }
  }
  .stack { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
  button { font: inherit; color: inherit; cursor: pointer; }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .chip { display: flex; align-items: center; gap: 8px; max-width: 380px; padding: 8px 14px;
    border: 1px solid var(--line); border-radius: 18px; background: var(--bg); font-weight: 500;
    box-shadow: 0 1px 3px rgb(0 0 0 / 30%); }
  .chip:hover { background: var(--hover); }
  .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  [data-state="syncing"] .dot { background: var(--accent); animation: pulse 1s ease-in-out infinite alternate; }
  [data-state="ok"] .dot { background: var(--good); }
  [data-state="warning"] .dot { background: #f9ab00; }
  [data-state="error"] .dot { background: var(--bad); }
  .chip .text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .panel { display: flex; flex-direction: column; width: 340px; max-height: min(calc(100vh - 88px), 720px);
    border: 1px solid var(--line); border-radius: 16px; background: var(--bg);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%); }
  .panel[hidden] { display: none; }
  .body { overflow: auto; overscroll-behavior: contain; padding: 16px 16px 0; }
  .bottom { padding: 0 16px 14px; }
  h2 { margin: 0 0 2px; font: 500 15px/20px "Google Sans", Roboto, Arial, sans-serif; }
  .headline { margin: 0 0 12px; color: var(--muted); }
  section { padding: 12px 0; border-top: 1px solid var(--line); }
  h3 { margin: 0 0 8px; font-size: 11px; font-weight: 500; letter-spacing: .6px; text-transform: uppercase; color: var(--muted); }
  h3 + .notes { margin-top: 0; }
  .tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px 12px; }
  .tile .value { display: block; font: 500 18px/24px "Google Sans", Roboto, Arial, sans-serif; font-variant-numeric: tabular-nums; }
  .tile .label { display: block; font-size: 12px; color: var(--muted); }
  .tile[data-tone="good"] .value { color: var(--good); }
  .tile[data-tone="bad"] .value { color: var(--bad); }
  .tile[data-zero] .value { color: var(--muted); font-weight: 400; }
  .notes { margin: 8px 0 0; padding: 0; list-style: none; color: var(--muted); font-size: 12px; }
  .problem { margin: 0 0 12px; padding: 10px 12px; border-radius: 8px; background: var(--warn-bg); }
  .problem[data-state="error"] { background: var(--bad-bg); }
  .problem strong { display: block; color: var(--warn); }
  .problem[data-state="error"] strong { color: var(--bad); }
  .problem ul { margin: 6px 0 0; padding-left: 18px; font-size: 12px; overflow-wrap: anywhere; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 12px; border-top: 1px solid var(--line); }
  .actions button { padding: 6px 12px; border: 1px solid var(--line); border-radius: 16px; background: var(--bg); color: var(--accent); font-weight: 500; }
  .actions button:hover { background: var(--hover); }
  .actions button.primary { border-color: var(--accent); background: var(--accent); color: var(--bg); }
  .actions button:disabled { opacity: .5; cursor: default; }
  .footer { margin: 10px 0 0; color: var(--muted); font-size: 12px; }
  @keyframes pulse { to { opacity: .3; } }
  @media (prefers-reduced-motion: reduce) { [data-state="syncing"] .dot { animation: none; } }
`;
  function createBadge(document2, { onAction }) {
    const make = (tag, attributes = {}, ...children) => {
      const node = document2.createElement(tag);
      for (const [name, value] of Object.entries(attributes)) {
        if (value !== null && value !== void 0 && value !== false) node.setAttribute(name, value === true ? "" : String(value));
      }
      node.append(...children.filter((child) => child !== null && child !== void 0));
      return node;
    };
    const host = document2.createElement("div");
    const root = host.attachShadow({ mode: "closed" });
    addStyles(document2, root);
    const text = make("span", { class: "text" });
    const chip = make(
      "button",
      { type: "button", class: "chip", "aria-live": "polite", "aria-expanded": "false", "aria-controls": "panel" },
      make("span", { class: "dot", "aria-hidden": "true" }),
      text
    );
    const panel = make("div", { class: "panel", id: "panel", role: "region", "aria-label": "Google Wallet export status", hidden: true });
    root.append(make("div", { class: "stack" }, panel, chip));
    let view = null;
    let state = null;
    chip.addEventListener("click", () => panel.hidden ? open() : close());
    host.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !panel.hidden) {
        close();
        chip.focus();
      }
    });
    document2.addEventListener("pointerdown", (event) => {
      if (!panel.hidden && !event.composedPath().includes(host)) close();
    }, true);
    function open() {
      panel.hidden = false;
      chip.setAttribute("aria-expanded", "true");
      render();
    }
    function close() {
      panel.hidden = true;
      chip.setAttribute("aria-expanded", "false");
    }
    function render() {
      if (panel.hidden || !view) return;
      const tile = ({ label, value, tone, hint }) => make(
        "div",
        { class: "tile", "data-tone": tone, "data-zero": value === 0, title: hint },
        make("span", { class: "value" }, typeof value === "number" ? value.toLocaleString() : String(value)),
        make("span", { class: "label" }, label)
      );
      panel.replaceChildren(
        make(
          "div",
          { class: "body" },
          make("h2", {}, "Google Wallet export"),
          make("p", { class: "headline" }, view.headline),
          view.problem && make(
            "div",
            { class: "problem", role: "alert", "data-state": state },
            make("strong", {}, view.problem.title),
            view.problem.summary,
            make("ul", {}, ...view.problem.lines.map((line) => make("li", {}, line)))
          ),
          ...view.sections.map((section) => make(
            "section",
            {},
            make("h3", {}, section.title),
            section.tiles.length ? make("div", { class: "tiles" }, ...section.tiles.map(tile)) : null,
            section.notes.length ? make("ul", { class: "notes" }, ...section.notes.map((note) => make("li", {}, note))) : null
          ))
        ),
        make(
          "div",
          { class: "bottom" },
          make("div", { class: "actions" }, ...view.actions.map((action) => {
            const button = make("button", { type: "button", class: action.primary ? "primary" : null, disabled: action.disabled, title: action.hint, "data-action": action.id }, action.label);
            button.addEventListener("click", () => onAction(action.id));
            return button;
          })),
          make("p", { class: "footer" }, view.footer)
        )
      );
    }
    return {
      show(nextState, message, title = message) {
        state = nextState;
        chip.dataset.state = nextState;
        text.textContent = message;
        chip.title = title;
        if (!host.isConnected) document2.body.append(host);
        render();
      },
      /** The panel's content: the output of statusView(). */
      setView(nextView) {
        view = nextView;
        render();
      },
      hide() {
        close();
        host.remove();
      },
      /** Brings back what was last shown, after hide(). */
      reveal() {
        if (state && !host.isConnected) document2.body.append(host);
      },
      open,
      close,
      /** Presses a panel button the way a user would, opening the panel first. */
      press(id) {
        open();
        const button = panel.querySelector(`[data-action="${id}"]`);
        if (!button || button.disabled) return false;
        button.click();
        return true;
      },
      get state() {
        if (!host.isConnected) return null;
        return { state, message: text.textContent, title: chip.title, open: !panel.hidden, panelText: panel.hidden ? null : visibleText(panel) };
      }
    };
  }
  function addStyles(document2, root) {
    const { CSSStyleSheet } = document2.defaultView;
    if (CSSStyleSheet && "adoptedStyleSheets" in root) {
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(STYLE);
        root.adoptedStyleSheets = [sheet];
        return;
      } catch {
      }
    }
    const style = document2.createElement("style");
    style.textContent = STYLE;
    root.append(style);
  }
  function visibleText(node) {
    const walker = node.ownerDocument.createTreeWalker(
      node,
      4
      /* NodeFilter.SHOW_TEXT */
    );
    const words = [];
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent.trim();
      if (text) words.push(text);
    }
    return words.join(" ");
  }

  // src/assert.js
  var AssertionError = class extends Error {
    constructor(message, details) {
      super(message);
      this.name = "AssertionError";
      this.details = details;
    }
  };
  function assert(condition, message, details) {
    if (!condition) throw new AssertionError(message, details);
  }

  // src/dates.js
  var MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  var MONTH_DAY = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2})(?:, (\d{4}))?$/;
  var ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var DAY_MS = 864e5;
  function localIsoDate(date) {
    return formatIsoDate(date.getFullYear(), date.getMonth(), date.getDate());
  }
  function addDays(isoDate, days) {
    return new Date(utcMidnight(isoDate) + days * DAY_MS).toISOString().slice(0, 10);
  }
  function daysBetween(fromIsoDate, toIsoDate) {
    return Math.round((utcMidnight(toIsoDate) - utcMidnight(fromIsoDate)) / DAY_MS);
  }
  function parseDisplayDate(label, now) {
    const text = String(label).trim();
    const today = localIsoDate(now);
    if (/^today$/i.test(text)) return today;
    if (/^yesterday$/i.test(text)) return addDays(today, -1);
    const match = MONTH_DAY.exec(text);
    assert(match, "date looks like Dec 15 or Dec 15, 2025", { label: text });
    const month = MONTHS.indexOf(match[1].toLowerCase());
    assert(month >= 0, "date names a month", { label: text });
    const day = Number(match[2]);
    let year = match[3] ? Number(match[3]) : now.getFullYear();
    if (!match[3] && formatIsoDate(year, month, day) > addDays(today, 1)) year -= 1;
    const iso = formatIsoDate(year, month, day);
    assert(new Date(utcMidnight(iso)).getUTCDate() === day, "date exists in the calendar", { label: text });
    return iso;
  }
  function formatIsoDate(year, monthIndex, day) {
    return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  function utcMidnight(isoDate) {
    const match = ISO_DATE.exec(isoDate);
    assert(match, "date is YYYY-MM-DD", { isoDate });
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }

  // src/categories.js
  var ICON = /\/category_icons\/([a-z0-9_]+?)(?:_new)?(?:_small|_large)?(?:_lt|_dk)?\.(?:png|svg|webp)(?:$|[?#])/;
  var LABELS = {
    food_drink: "Food & drink",
    health: "Health",
    shopping: "Shopping",
    travel: "Travel"
  };
  function categoryFromIcon(src) {
    const match = ICON.exec(src ?? "");
    if (!match) return null;
    const id = match[1];
    return { id, label: LABELS[id] ?? humanize(id) };
  }
  function humanize(id) {
    const words = id.replaceAll("_", " ");
    return words[0].toUpperCase() + words.slice(1);
  }

  // src/redact.js
  var KEPT_ATTRIBUTES = ["data-id", "role", "jsname", "class", "href", "aria-label", "src"];
  var VOID = /* @__PURE__ */ new Set(["img", "br", "hr", "input", "meta", "link", "source", "wbr"]);
  var KEEP = new Set(
    "jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september october november december today yesterday on at in of to for this the and ending open view more information transaction transactions pending posted declined refund refunded returned reversed canceled cancelled authorized authorization credit debit card visa mastercard amex american express discover account usd plaid linked".split(" ")
  );
  function redactText(text) {
    return String(text).replace(/\d/g, "9").replace(/\p{L}+/gu, (word) => KEEP.has(word.toLowerCase()) ? word : word.replace(/\p{Lu}/gu, "X").replace(/[^X]/gu, "x")).replace(/[^\S ]|[\u00a0\u2000-\u200f\u2028-\u202f\u205f\u3000\ufeff]/gu, (char) => char === "\n" ? "⏎" : `⟨U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}⟩`);
  }
  function shapeOf(value, depth = 1) {
    if (value === null) return "null";
    if (Array.isArray(value)) return depth > 0 ? value.map((item) => shapeOf(item, depth - 1)) : `array(${value.length})`;
    if (typeof value === "string") return `string(${value.length})`;
    if (typeof value === "object") return depth > 0 ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shapeOf(v, depth - 1)])) : "object";
    return typeof value;
  }
  function rowSkeleton(element, budget = { left: 3e3 }) {
    if (budget.left <= 0) return "";
    if (element.nodeType === 3) return take(budget, redactText(element.textContent.replace(/\s+/g, " ")));
    if (element.nodeType !== 1) return "";
    const tag = element.tagName.toLowerCase();
    const attributes = KEPT_ATTRIBUTES.filter((name) => element.hasAttribute(name)).map((name) => ` ${name}="${attributeValue(name, element.getAttribute(name))}"`).join("");
    let out = take(budget, `<${tag}${attributes}>`);
    if (VOID.has(tag)) return out;
    for (const child of element.childNodes) out += rowSkeleton(child, budget);
    return out + take(budget, `</${tag}>`);
  }
  function attributeValue(name, value) {
    if (name === "aria-label") return redactText(value);
    if (name === "href") return value.replace(/transactions\/([^/?#]+)/, (_m, id) => `transactions/{id: ${id.length} chars}`);
    if (name === "src") return /\/category_icons\//.test(value) ? value : `{image from ${hostOf(value)}}`;
    return value;
  }
  function hostOf(url) {
    try {
      return new URL(url, "https://unknown.invalid").hostname;
    } catch {
      return "unparseable";
    }
  }
  function take(budget, text) {
    if (budget.left <= 0) return "";
    const piece = text.slice(0, budget.left);
    budget.left -= text.length;
    return piece.length < text.length ? `${piece}…` : piece;
  }

  // src/money.js
  var DISPLAY_AMOUNT = /^([+\-\u2212])?\s*([^\d\s.,+\-\u2212]*)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;
  var CURRENCY_BY_SYMBOL = { $: "USD", "€": "EUR", "£": "GBP" };
  function parseDisplayAmount(text) {
    const match = DISPLAY_AMOUNT.exec(String(text).trim());
    assert(match, "amount looks like $1,234.56", { text: redactText(text) });
    const [, sign = "", symbol, whole, fraction = ""] = match;
    return { amount: canonicalDecimal(whole.replaceAll(",", ""), fraction), symbol, sign: sign === "+" ? "+" : sign ? "-" : "" };
  }
  function amountFromUnitsAndNanos(units, nanos = 0) {
    assert(/^\d+$/.test(String(units)), "units is a non-negative integer", { type: typeof units, text: redactText(units) });
    assert(Number.isInteger(nanos) && nanos >= 0 && nanos < 1e9, "nanos is an integer in [0, 1e9)", { type: typeof nanos });
    return canonicalDecimal(String(units), String(nanos).padStart(9, "0"));
  }
  function currencyForSymbol(symbol) {
    return CURRENCY_BY_SYMBOL[symbol] ?? null;
  }
  function canonicalDecimal(whole, fraction) {
    const units = whole.replace(/^0+(?=\d)/, "");
    const digits = fraction.padEnd(2, "0");
    return `${units}.${digits.slice(0, 2)}${digits.slice(2).replace(/0+$/, "")}`;
  }

  // src/dom.js
  var ITEM_SELECTOR = '[data-id="transaction-item"]';
  var TRANSACTION_ID = /^[A-Za-z0-9_-]{6,64}$/;
  var LABEL = /^(?<merchant>.+) on (?<date>[A-Z][a-z]+\.? \d{1,2}(?:, \d{4})?|Today|Yesterday), (?<amount>[+\-\u2212]?[^\d\s,]*\d[\d,]*(?:\.\d+)?) ?, (?<details>.+?)\. Open to view\b/u;
  var CARD = /^(?<network>.+?) ending in (?<digits>[\d ]+)$/;
  function scrapeTransactions(root, now) {
    const transactions = [];
    const failures = [];
    const duplicates = [];
    const items = root.querySelectorAll(ITEM_SELECTOR);
    items.forEach((item, index) => {
      try {
        const transaction = parseTransactionItem(item, now);
        if (transactions.some((t) => t.id === transaction.id)) duplicates.push(transaction.id);
        else transactions.push({ ...transaction, index });
      } catch (error) {
        failures.push({ index, message: error.message, details: error.details, row: rowSkeleton(item) });
      }
    });
    assert(transactions.length + failures.length + duplicates.length === items.length, "every row is parsed, failed or a duplicate", {
      rows: items.length,
      parsed: transactions.length,
      failed: failures.length,
      duplicates: duplicates.length
    });
    return { transactions, failures, duplicates, rows: items.length };
  }
  function parseTransactionItem(item, now) {
    const link = item.querySelector('a[href*="transactions/"]');
    assert(link, "transaction item links to its details page");
    const url = new URL(link.getAttribute("href"), link.baseURI);
    const id = url.pathname.split("/").pop();
    assert(TRANSACTION_ID.test(id), "details link ends in a transaction id", { path: redactText(url.pathname) });
    const label = normalizeSpace(link.getAttribute("aria-label") ?? "");
    const match = LABEL.exec(label);
    assert(match, "link label reads '<merchant> on <date>, <amount>, [<status>, ]<card> ending in <digits>. Open to view…'", {
      id,
      label: redactText(label)
    });
    const { merchant, date, amount, details } = match.groups;
    const parts = details.split(", ");
    const card = CARD.exec(parts.pop());
    assert(card, "label ends with '<network> ending in <digits>'", { id, label: redactText(label) });
    const cardEnding = card.groups.digits.replaceAll(" ", "");
    assert(/^\d{4,5}$/.test(cardEnding), "card ending has 4 or 5 digits", { id, label: redactText(label) });
    const money = parseDisplayAmount(amount);
    return {
      id,
      url: url.href,
      merchant,
      date: parseDisplayDate(date, now),
      amount: money.amount,
      symbol: money.symbol,
      sign: money.sign,
      status: statusFromLabels(parts),
      cardNetwork: card.groups.network,
      cardEnding,
      category: categoryFromIcon(item.querySelector('img[src*="/category_icons/"]')?.getAttribute("src"))
    };
  }
  function statusFromLabels(labels) {
    if (labels.length === 0) return "posted";
    if (labels.some((label) => /^pending$/i.test(label))) return "pending";
    return labels.join(" ").toLowerCase();
  }
  function findViewMoreButton(root) {
    return [...root.querySelectorAll('button, [role="button"]')].find(
      (element) => /^view more transactions$/i.test(normalizeSpace(element.textContent))
    ) ?? null;
  }
  function normalizeSpace(text) {
    return String(text).replace(/\s+/gu, " ").trim();
  }

  // src/embedded.js
  var STATUS_CODES = { 1: "posted", 2: "pending" };
  function embeddedTransactions(scriptTexts) {
    const transactions = /* @__PURE__ */ new Map();
    const failures = [];
    const blocks = [];
    for (const { key, data } of extractDataBlocks(scriptTexts)) {
      const records = data?.[0];
      const holdsTransactions = Array.isArray(records) && records.length > 0 && records.every(looksLikeTransaction);
      blocks.push({ key, holdsTransactions, entries: Array.isArray(records) ? records.length : null, firstEntryShape: shapeOf(Array.isArray(records) ? records[0] : records) });
      if (!holdsTransactions) continue;
      for (const record of records) {
        try {
          const transaction = decodeTransactionRecord(record);
          transactions.set(transaction.id, transaction);
        } catch (error) {
          failures.push({ key, id: record[0], message: error.message, details: error.details, recordShape: shapeOf(record) });
        }
      }
    }
    return { transactions, failures, blocks };
  }
  function decodeTransactionRecord(record) {
    const [id, money, merchant, time, card, statusCode, , description] = record;
    assert(typeof id === "string" && TRANSACTION_ID.test(id), "record[0] is a transaction id", { id });
    assert(Array.isArray(money) && /^[A-Z]{3}$/.test(money[0]), "record[1] is [currency, units, nanos]", { id, shape: shapeOf(money) });
    assert(Array.isArray(merchant) && typeof merchant[1] === "string", "record[2][1] is the merchant name", { id, shape: shapeOf(merchant) });
    assert(Array.isArray(time) && Number.isInteger(time[0]) && time[0] > 1e9, "record[3][0] is epoch seconds", { id, shape: shapeOf(time) });
    assert(Array.isArray(card) && typeof card[0] === "string", "record[4][0] is the card name", { id, shape: shapeOf(card) });
    return {
      id,
      amount: amountFromUnitsAndNanos(money[1] ?? 0, money[2] ?? 0),
      currency: money[0],
      merchant: normalizeSpace(merchant[1]),
      transactedAt: new Date(time[0] * 1e3).toISOString().replace(".000Z", "Z"),
      status: STATUS_CODES[statusCode] ?? null,
      description: typeof description === "string" && description.trim() ? normalizeSpace(description) : null,
      location: decodeLocation(merchant[4]),
      category: categoryFromIcon(Array.isArray(merchant[12]) ? merchant[12][0] : null),
      cardName: normalizeSpace(card[0])
    };
  }
  function decodeLocation(place) {
    if (!Array.isArray(place) || typeof place[0] !== "string" || !place[0].trim()) return null;
    const [latitude, longitude] = Array.isArray(place[1]) ? place[1] : [];
    const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);
    return { address: normalizeSpace(place[0]), ...hasCoordinates ? { latitude, longitude } : {} };
  }
  function looksLikeTransaction(record) {
    return Array.isArray(record) && typeof record[0] === "string" && Array.isArray(record[1]) && typeof record[1][0] === "string" && Array.isArray(record[3]);
  }
  function extractDataBlocks(scriptTexts) {
    const blocks = [];
    for (const text of scriptTexts) {
      if (!text.includes("AF_initDataCallback")) continue;
      const dataAt = text.search(/\bdata:\s*\[/);
      if (dataAt < 0) continue;
      const json = readArrayLiteral(text, text.indexOf("[", dataAt));
      if (json === null) continue;
      try {
        blocks.push({ key: /\bkey:\s*(['"])(.*?)\1/.exec(text)?.[2] ?? null, data: JSON.parse(json) });
      } catch {
      }
    }
    return blocks;
  }
  function readArrayLiteral(text, open) {
    let depth = 0;
    let inString = false;
    let out = "";
    for (let i = open; i < text.length; i++) {
      const char = text[i];
      if (inString) {
        out += char;
        if (char === "\\") out += text[++i];
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === "[" || char === "{") depth++;
      else if (char === "]" || char === "}") depth--;
      else if (char === "," && "]}".includes(text[nextNonSpace(text, i + 1)])) continue;
      out += char;
      if (depth === 0) return out;
    }
    return null;
  }
  function nextNonSpace(text, from) {
    let i = from;
    while (i < text.length && /\s/.test(text[i])) i++;
    return i;
  }

  // src/log.js
  var LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
  var MAX_STRING = 400;
  var MAX_ENTRY = 2e3;
  function createLogger({ tag, level = "info", sink = console, capacity = 300, clock = () => /* @__PURE__ */ new Date() }) {
    const threshold = LEVELS[level];
    if (threshold === void 0) throw new Error(`log level is one of ${Object.keys(LEVELS).join(", ")}`);
    const trail = [];
    function make(prefix) {
      const method = (name) => (message, details) => {
        const text = prefix ? `[${prefix}] ${message}` : String(message);
        trail.push(`${clock().toISOString().slice(11, 23)} ${name.padEnd(5)} ${text}${details === void 0 ? "" : ` ${serialize(details)}`}`.slice(0, MAX_ENTRY));
        if (trail.length > capacity) trail.shift();
        if (LEVELS[name] >= threshold) {
          if (details === void 0) sink[name](text);
          else sink[name](text, details);
        }
      };
      return {
        debug: method("debug"),
        info: method("info"),
        warn: method("warn"),
        error: method("error"),
        withTag: (other) => make(other),
        trail: () => [...trail]
      };
    }
    return make(tag);
  }
  function serialize(value) {
    try {
      return JSON.stringify(value, (_key, inner) => {
        if (isError(inner)) return errorFields(inner);
        if (typeof inner === "bigint") return String(inner);
        if (typeof inner === "string" && inner.length > MAX_STRING) return `${inner.slice(0, MAX_STRING)}…(${inner.length} chars)`;
        if (typeof inner === "function") return `[function ${inner.name || "anonymous"}]`;
        if (inner && typeof inner === "object" && typeof inner.nodeType === "number") return `[${inner.nodeName}]`;
        return inner;
      });
    } catch (error) {
      return `[unserializable: ${error.message}]`;
    }
  }
  function isError(value) {
    return Object.prototype.toString.call(value) === "[object Error]";
  }
  function errorFields(error) {
    const fields = { name: error.name, message: error.message };
    for (const key of ["assertion", "stage", "details", "action", "current_revision"]) {
      if (error[key] !== void 0) fields[key] = error[key];
    }
    return fields;
  }

  // src/diagnostics.js
  function pageFingerprint(document2) {
    const rows = [...document2.querySelectorAll(ITEM_SELECTOR)];
    const inline = embeddedTransactions([...document2.scripts].map((script) => script.textContent));
    const sampleRow = rows[0] ?? document2.querySelector('a[href*="transactions/"]')?.closest("li") ?? null;
    return {
      path: document2.location?.pathname ?? null,
      readyState: document2.readyState,
      title: document2.title,
      headings: [...document2.querySelectorAll("h1, h2")].slice(0, 5).map((h) => redactText(h.textContent.trim()).slice(0, 120)),
      rows: rows.length,
      rowsWithDetailsLink: rows.filter((row) => row.querySelector('a[href*="transactions/"]')).length,
      rowsWithLabel: rows.filter((row) => row.querySelector("a[aria-label]")).length,
      detailsLinksAnywhere: document2.querySelectorAll('a[href*="transactions/"]').length,
      viewMoreButton: findViewMoreButton(document2) !== null,
      inlineBlocks: inline.blocks,
      inlineTransactions: inline.transactions.size,
      sampleRow: sampleRow ? rowSkeleton(sampleRow) : null
    };
  }
  function describeProblem(stage, error) {
    const fields = isError(error) ? errorFields(error) : { message: String(error) };
    return { stage, ...fields };
  }
  function formatReport({ environment, problem, lastSync, fingerprint, trail }) {
    const body = { ...environment, problem: problem ?? null, lastSync: lastSync ?? null, page: fingerprint, log: trail };
    return [
      "----- google-wallet-export diagnostic report -----",
      JSON.stringify(body, (_key, value) => typeof value === "bigint" ? String(value) : value, 2),
      "----- end of report -----"
    ].join("\n");
  }

  // src/record.js
  var RECORD_FIELDS = [
    "id",
    "status",
    "date",
    "transacted_at",
    "merchant",
    "description",
    "amount",
    "currency",
    "direction",
    "category",
    "category_id",
    "card",
    "card_ending",
    "location",
    "url"
  ];
  function buildRecord(listed, inline) {
    const record = {
      id: listed.id,
      status: listed.status,
      date: listed.date,
      merchant: listed.merchant,
      amount: listed.amount,
      currency: currencyForSymbol(listed.symbol),
      // Refunds haven't been observed; Wallet shows purchases unsigned, so a "+" is taken as money in.
      direction: listed.sign === "+" ? "credit" : "debit",
      category: listed.category?.label,
      category_id: listed.category?.id,
      card: `${listed.cardNetwork} •••• ${listed.cardEnding}`,
      card_ending: listed.cardEnding,
      url: listed.url
    };
    if (!inline) return { record: canonicalRecord(record), warning: null };
    const mismatch = disagreement(listed, inline);
    if (mismatch) {
      return { record: canonicalRecord(record), warning: `inline page data disagrees on ${mismatch}; using the list only` };
    }
    return {
      record: canonicalRecord({
        ...record,
        transacted_at: inline.transactedAt,
        description: inline.description,
        currency: inline.currency,
        category: (listed.category ?? inline.category)?.label,
        category_id: (listed.category ?? inline.category)?.id,
        location: inline.location
      }),
      warning: null
    };
  }
  function disagreement(listed, inline) {
    if (listed.amount !== inline.amount) return "amount";
    if (listed.merchant !== inline.merchant) return "merchant";
    if (inline.status && inline.status !== listed.status) return "status";
    if (!inline.cardName.endsWith(listed.cardEnding)) return "card";
    return null;
  }
  var RULES = {
    id: (value) => /^[A-Za-z0-9_-]{6,64}$/.test(value),
    status: (value) => typeof value === "string" && value.length > 0,
    date: (value) => /^\d{4}-\d{2}-\d{2}$/.test(value),
    transacted_at: (value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value),
    merchant: (value) => typeof value === "string" && value.length > 0,
    description: (value) => typeof value === "string",
    amount: (value) => /^\d+\.\d{2,9}$/.test(value),
    currency: (value) => /^[A-Z]{3}$/.test(value),
    direction: (value) => value === "debit" || value === "credit",
    category: (value) => typeof value === "string",
    category_id: (value) => /^[a-z0-9_]+$/.test(value),
    card: (value) => typeof value === "string" && value.length > 0,
    card_ending: (value) => /^\d{4,5}$/.test(value),
    location: (value) => value && typeof value === "object" && typeof value.address === "string",
    url: (value) => /^https:\/\/wallet\.google\.com\//.test(value)
  };
  var REQUIRED = ["id", "status", "date", "merchant", "amount", "direction", "card", "card_ending", "url"];
  function assertValidRecord(record) {
    const missing = REQUIRED.filter((field) => record[field] === void 0);
    const invalid = Object.keys(RULES).filter((field) => record[field] !== void 0 && !RULES[field](record[field]));
    assert(missing.length === 0 && invalid.length === 0, "record has every required field, each well formed", {
      id: record.id,
      missing,
      invalid: Object.fromEntries(invalid.map((field) => [field, typeof record[field]]))
    });
  }
  function canonicalRecord(record) {
    const keys = [...RECORD_FIELDS, ...Object.keys(record).filter((key) => !RECORD_FIELDS.includes(key)).sort()];
    return Object.fromEntries(keys.filter((key) => record[key] !== void 0 && record[key] !== null).map((key) => [key, record[key]]));
  }
  function sameRecord(a, b) {
    return sortedJson(canonicalRecord(a)) === sortedJson(canonicalRecord(b));
  }
  function sortedJson(value) {
    return JSON.stringify(
      value,
      (_key, inner) => inner && typeof inner === "object" && !Array.isArray(inner) ? Object.fromEntries(Object.keys(inner).sort().map((key) => [key, inner[key]])) : inner
    );
  }

  // src/export.js
  function exportFile(records, { prefix }) {
    assert(records.length > 0, "there are transactions to export", { records: records.length });
    for (const record of records) assertValidRecord(record);
    const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date) || (a.transacted_at ?? "").localeCompare(b.transacted_at ?? "") || a.id.localeCompare(b.id));
    const from = sorted[0].date;
    const to = sorted.at(-1).date;
    return {
      filename: `${prefix}.${from === to ? from : `${from}_${to}`}.json`,
      text: `${JSON.stringify(sorted.map(canonicalRecord), null, 2)}
`,
      count: sorted.length,
      from,
      to
    };
  }
  function saveFile(window2, filename, text) {
    const url = window2.URL.createObjectURL(new window2.Blob([text], { type: "application/json" }));
    const link = window2.document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    window2.document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      window2.setTimeout(() => window2.URL.revokeObjectURL(url), 6e4);
    }
  }

  // src/page.js
  function isTransactionsList(location) {
    return location.hostname === "wallet.google.com" && /^\/wallet\/plaid\/transactions\/?$/.test(location.pathname);
  }
  function scrapePage(document2, now, { inlineFresh = true } = {}) {
    const listed = scrapeTransactions(document2, now);
    const inline = embeddedTransactions([...document2.scripts].map((script) => script.textContent));
    const warnings = [];
    const notes = [];
    const inlineIssues = inlineFresh ? warnings : notes;
    const records = listed.transactions.map((transaction) => {
      const { record, warning } = buildRecord(transaction, inline.transactions.get(transaction.id));
      if (warning) inlineIssues.push(`${transaction.id}: ${warning}`);
      return record;
    });
    warnings.push(...sanityWarnings(listed, localIsoDate(now)));
    const unmatched = unmatchedInline(listed, inline);
    if (unmatched) inlineIssues.push(unmatched);
    const complete = listed.failures.length === 0 && records.length > 0;
    return {
      records,
      coverage: complete ? { from: oldestDate(records) } : null,
      failures: [...listed.failures, ...inline.failures],
      warnings,
      notes,
      stats: {
        rows: listed.rows,
        parsed: listed.transactions.length,
        failed: listed.failures.length,
        duplicates: listed.duplicates.length,
        inlineTransactions: inline.transactions.size,
        inlineFailed: inline.failures.length,
        enriched: records.filter((record) => record.transacted_at).length,
        inlineBlocks: inline.blocks.map((block) => `${block.key}:${block.holdsTransactions ? block.entries : "-"}`).join(" ")
      }
    };
  }
  function sanityWarnings(listed, today) {
    const warnings = [];
    const { transactions } = listed;
    for (let i = 1; i < transactions.length; i++) {
      const [above, below] = [transactions[i - 1], transactions[i]];
      if (below.date > above.date) {
        warnings.push(`rows ${above.index} and ${below.index} are not newest first (${above.id} ${above.date}, then ${below.id} ${below.date}); a date may be misread`);
      }
    }
    const tomorrow = addDays(today, 1);
    for (const t of transactions.filter((t2) => t2.date > tomorrow)) warnings.push(`${t.id} is dated ${t.date}, after tomorrow`);
    if (listed.duplicates.length) warnings.push(`listed more than once: ${listed.duplicates.join(", ")}`);
    return warnings;
  }
  function unmatchedInline(listed, inline) {
    const shown = new Set(listed.transactions.map((t) => t.id));
    const unmatched = [...inline.transactions.keys()].filter((id) => !shown.has(id));
    if (unmatched.length === 0 || listed.failures.length > 0) return null;
    return `inline data has ${unmatched.length} transaction(s) the list doesn't show: ${unmatched.slice(0, 5).join(", ")}`;
  }
  function oldestDate(items) {
    return items.reduce((oldest, item) => oldest === null || item.date < oldest ? item.date : oldest, null);
  }
  async function expandHistory(document2, { now, shouldContinue, maxPages, timeoutMs, log: log2 }) {
    let pages = 0;
    const count = () => document2.querySelectorAll(ITEM_SELECTOR).length;
    while (true) {
      const oldest = oldestDate(scrapeTransactions(document2, now).transactions);
      if (!shouldContinue(oldest)) return done("reached", { oldest });
      if (pages >= maxPages) return done("max-pages", { oldest });
      const button = findViewMoreButton(document2);
      if (!button) return done("no-button", { oldest });
      const before = count();
      const started = Date.now();
      log2.debug(`clicking View more (page ${pages + 1}, ${before} rows, oldest ${oldest})`);
      button.click();
      if (!await waitFor(document2, () => count() > before, timeoutMs)) return done("timeout", { oldest, rows: before, waitedMs: timeoutMs });
      pages++;
      log2.debug(`View more loaded ${count() - before} rows in ${Date.now() - started}ms`);
    }
    function done(stopped, details) {
      log2.debug(`stopped loading older transactions: ${stopped}`, { pages, ...details });
      return { pages, stopped };
    }
  }
  function waitFor(document2, condition, timeoutMs) {
    const { MutationObserver, setTimeout, clearTimeout } = document2.defaultView;
    return new Promise((resolve) => {
      const finish = (result) => {
        observer.disconnect();
        clearTimeout(timer);
        resolve(result);
      };
      const observer = new MutationObserver(() => condition() && finish(true));
      const timer = setTimeout(() => finish(false), timeoutMs);
      observer.observe(document2.body, { childList: true, subtree: true });
      if (condition()) finish(true);
    });
  }

  // src/stats.js
  var NANOS_PER_UNIT = 1000000000n;
  function summarizeRecords(records) {
    const statuses = {};
    const cards = /* @__PURE__ */ new Map();
    const totals = /* @__PURE__ */ new Map();
    let from = null;
    let to = null;
    for (const record of records) {
      statuses[record.status] = (statuses[record.status] ?? 0) + 1;
      cards.set(record.card, (cards.get(record.card) ?? 0) + 1);
      if (from === null || record.date < from) from = record.date;
      if (to === null || record.date > to) to = record.date;
      const currency = record.currency ?? "?";
      if (!totals.has(currency)) totals.set(currency, { currency, spent: 0n, pending: 0n, refunds: 0n });
      const total = totals.get(currency);
      const nanos = toNanos(record.amount);
      if (record.direction === "credit") total.refunds += nanos;
      else if (record.status === "pending") total.pending += nanos;
      else if (record.status === "posted") total.spent += nanos;
    }
    return {
      count: records.length,
      statuses,
      from,
      to,
      cards: [...cards].map(([card, count]) => ({ card, count })).sort((a, b) => b.count - a.count),
      totals: [...totals.values()]
    };
  }
  function toNanos(amount) {
    const [whole, fraction = ""] = String(amount).split(".");
    return BigInt(whole) * NANOS_PER_UNIT + BigInt(fraction.padEnd(9, "0").slice(0, 9));
  }
  function formatMoney(nanos, currency, locale) {
    const value = Number(nanos) / 1e9;
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency }).format(value);
    } catch {
      return `${value.toFixed(2)} ${currency}`;
    }
  }
  function formatDay(isoDate, thisYear, locale) {
    const [year, month, day] = isoDate.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    return date.toLocaleDateString(locale, { month: "short", day: "numeric", ...year === thisYear ? {} : { year: "numeric" } });
  }

  // src/status.js
  var MAX_PROBLEM_LINES = 4;
  function statusView({ headline, needsSetup, busy, lastSync, problem, session, folder, now, locale }) {
    const sections = [];
    const thisYear = now.getFullYear();
    if (lastSync) {
      const { stats, summary, expansion, result, folderTotals } = lastSync;
      sections.push({
        title: "On this page",
        tiles: [
          { label: "rows", value: stats.rows },
          { label: "read", value: stats.parsed, tone: stats.parsed === stats.rows ? "good" : null },
          { label: "unreadable", value: stats.failed, tone: stats.failed ? "bad" : null },
          { label: "with full details", value: stats.enriched, hint: "Exact time, bank description and address, from a full page load" }
        ],
        notes: [
          summary.from && `${formatDay(summary.from, thisYear, locale)} – ${formatDay(summary.to, thisYear, locale)}`,
          statusBreakdown(summary.statuses),
          stats.duplicates ? `${stats.duplicates} listed twice` : null,
          expansion.pages ? `Loaded ${expansion.pages} more page${expansion.pages === 1 ? "" : "s"} of history` : null
        ].filter(Boolean)
      });
      if (result) sections.push({
        title: "Saved to Homefolder",
        tiles: [
          { label: "new", value: result.create, tone: result.create ? "good" : null },
          { label: "updated", value: result.update },
          { label: "removed", value: result.remove, hint: "Pending charges that disappeared from Wallet" },
          { label: "made final", value: result.madeFinal, hint: "Posted at least a week ago; Homefolder won't let them change" },
          { label: "unchanged", value: result.unchanged },
          { label: "failed", value: result.failed.length, tone: result.failed.length ? "bad" : null }
        ],
        notes: [`${folder} holds ${folderTotals.total} transaction${folderTotals.total === 1 ? "" : "s"}, ${folderTotals.final} final`]
      });
      if (summary.totals.length) {
        sections.push({
          title: "Spending shown",
          tiles: summary.totals.flatMap((total) => [
            { label: suffix("spent", total.currency, summary), value: formatMoney(total.spent, total.currency, locale) },
            { label: suffix("pending", total.currency, summary), value: formatMoney(total.pending, total.currency, locale) },
            ...total.refunds ? [{ label: suffix("refunds", total.currency, summary), value: formatMoney(total.refunds, total.currency, locale) }] : []
          ]),
          notes: [summary.cards.map(({ card, count }) => `${card} × ${count}`).join(" · ")]
        });
      }
    }
    if (needsSetup) {
      sections.push({
        title: "Homefolder",
        tiles: [],
        notes: ["Not connected. Connect it to sync these transactions automatically, then reload this page once you've approved access."]
      });
    }
    const download = [
      { id: "download", label: "Download JSON", primary: needsSetup && !problem, disabled: !!busy, hint: "The transactions loaded on this page" },
      { id: "fullDownload", label: "Download full history", disabled: !!busy, hint: "Loads every older transaction Wallet has, then downloads them" }
    ];
    return {
      headline,
      sections,
      problem: problem ? problemView(problem) : null,
      footer: footer({ lastSync, session, busy, needsSetup, locale }),
      actions: [
        ...needsSetup ? [...download, { id: "connect", label: "Connect Homefolder" }] : [
          { id: "sync", label: busy === "Syncing" ? "Syncing…" : "Sync now", primary: !problem, disabled: !!busy },
          { id: "fullSync", label: "Sync full history", disabled: !!busy },
          download[0]
        ],
        { id: "copy", label: "Copy diagnostic report", primary: !!problem }
      ]
    };
  }
  function statusBreakdown(statuses) {
    return Object.entries(statuses).sort(([a], [b]) => a === "pending" ? -1 : b === "pending" ? 1 : a.localeCompare(b)).map(([status, count]) => `${count} ${status}`).join(" · ");
  }
  function suffix(label, currency, summary) {
    return summary.totals.length > 1 ? `${label} (${currency})` : label;
  }
  function problemView(problem) {
    const lines = [
      ...(problem.failures ?? []).map((f) => `Row ${f.index}: ${f.message}`),
      ...problem.warnings ?? [],
      ...(problem.failed ?? []).map((f) => `${f.filename}: ${f.error}`)
    ];
    if (!lines.length) lines.push(problem.assertion ? `Expected: ${problem.assertion}` : problem.message);
    const more = lines.length - MAX_PROBLEM_LINES;
    return {
      title: problem.title ?? `Couldn't ${problem.stage}`,
      summary: problem.message,
      lines: [...lines.slice(0, MAX_PROBLEM_LINES), ...more > 0 ? [`…and ${more} more in the diagnostic report`] : []]
    };
  }
  function footer({ lastSync, session, busy, needsSetup, locale }) {
    const time = (iso) => new Date(iso).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
    const parts = [];
    if (busy) parts.push(`${busy} now`);
    if (lastSync) parts.push(`Last ${needsSetup || !lastSync.result ? "read" : "sync"} ${time(lastSync.at)}, took ${formatDuration(lastSync.durationMs)}`);
    if (session.syncs) parts.push(`${session.syncs} sync${session.syncs === 1 ? "" : "s"} and ${session.written} write${session.written === 1 ? "" : "s"} this visit`);
    if (session.lastDownload) {
      const { filename, count, at } = session.lastDownload;
      parts.push(`Downloaded ${filename} (${count} transaction${count === 1 ? "" : "s"}) at ${time(at)}`);
    }
    return parts.join(" · ") || "Waiting for transactions to appear";
  }
  function formatDuration(ms) {
    return ms < 1e3 ? `${ms} ms` : `${(ms / 1e3).toFixed(1)} s`;
  }

  // src/plan.js
  var FILENAME = /^(\d{4}-\d{2}-\d{2})\.([A-Za-z0-9_-]+)\.json$/;
  function recordFilename(record) {
    return `${record.date}.${record.id}.json`;
  }
  function indexDocuments(entries) {
    const byId = /* @__PURE__ */ new Map();
    const ignored = [];
    for (const entry of entries) {
      const match = FILENAME.exec(entry.filename);
      if (!match || byId.has(match[2])) {
        ignored.push(entry.filename);
        continue;
      }
      byId.set(match[2], { filename: entry.filename, date: match[1], revision: entry.revision, final: entry.final === true });
    }
    return { byId, ignored };
  }
  function isSettled(record, today, finalizeAfterDays) {
    return record.status === "posted" && daysBetween(record.date, today) >= finalizeAfterDays;
  }
  function planSync({ records, existing, coverage, today, finalizeAfterDays }) {
    const settled = (record) => isSettled(record, today, finalizeAfterDays);
    const actions = [];
    const listed = /* @__PURE__ */ new Set();
    for (const record of records) {
      listed.add(record.id);
      const doc = existing.get(record.id);
      if (!doc) {
        actions.push({ type: "create", id: record.id, filename: recordFilename(record), content: record, final: settled(record) });
      } else if (doc.final) {
        actions.push({ type: "unchanged", id: record.id, filename: doc.filename });
      } else {
        actions.push(rewrite(doc, record.id, canonicalRecord({ ...doc.content, ...record }), settled));
      }
    }
    for (const [id, doc] of existing) {
      if (listed.has(id) || doc.final) continue;
      const removed = coverage !== null && doc.content.status !== "removed" && doc.content.date > coverage.from;
      actions.push(rewrite(doc, id, removed ? { ...doc.content, status: "removed" } : doc.content, settled));
    }
    checkPlan(actions, records, existing);
    return actions;
  }
  function checkPlan(actions, records, existing) {
    const perId = /* @__PURE__ */ new Map();
    for (const action of actions) perId.set(action.id, (perId.get(action.id) ?? 0) + 1);
    const expected = /* @__PURE__ */ new Set([...records.map((r) => r.id), ...[...existing].filter(([, doc]) => !doc.final).map(([id]) => id)]);
    const doubled = [...perId].filter(([, n]) => n > 1).map(([id]) => id);
    const unplanned = [...expected].filter((id) => !perId.has(id));
    assert(doubled.length === 0 && unplanned.length === 0, "every record and provisional document has exactly one action", { doubled, unplanned });
    const stored = new Set([...existing.values()].map((doc) => doc.filename));
    const created = actions.filter((a) => a.type === "create").map((a) => a.filename);
    const clashing = created.filter((name, i) => stored.has(name) || created.indexOf(name) !== i);
    assert(clashing.length === 0, "new filenames are unique", { clashing });
  }
  function rewrite(doc, id, content, settled) {
    const final = settled(content);
    const base = { id, filename: doc.filename, revision: doc.revision };
    if (!sameRecord(doc.content, content)) {
      const removed = content.status === "removed" && doc.content.status !== "removed";
      return { ...base, type: removed ? "remove" : "update", content, final };
    }
    return { ...base, type: final ? "finalize" : "unchanged" };
  }
  function summarize(actions) {
    const summary = { create: 0, update: 0, remove: 0, finalize: 0, unchanged: 0 };
    for (const action of actions) summary[action.type]++;
    return summary;
  }

  // src/sync.js
  var LOST_RACE = /* @__PURE__ */ new Set(["revision_conflict", "final"]);
  var CREATE_STATUSES = /* @__PURE__ */ new Set(["created", "duplicate", "accepted"]);
  async function readFolder(hf, folder, log2) {
    const started = Date.now();
    const listing = await hf.list_documents({ folder, include_metadata: true });
    assert(Array.isArray(listing?.items), "list_documents returns items", { folder, shape: typeof listing?.items });
    for (const item of listing.items) {
      assert(
        item && typeof item.filename === "string" && typeof item.final === "boolean",
        "each listed document has a filename and a final flag",
        { folder, keys: item && Object.keys(item) }
      );
    }
    const { byId, ignored } = indexDocuments(listing.items);
    if (ignored.length) log2.info(`leaving ${ignored.length} file(s) not named <date>.<id>.json alone`, ignored.slice(0, 20));
    const provisional = [...byId.values()].filter((doc) => !doc.final);
    for (const doc of provisional) Object.assign(doc, await readDocument(hf, folder, doc.filename));
    log2.info(`folder ${folder}: ${byId.size} record(s), ${byId.size - provisional.length} final, ${provisional.length} provisional read in ${Date.now() - started}ms`);
    log2.debug("provisional records", provisional.map((doc) => `${doc.filename} ${doc.content.status}`));
    return byId;
  }
  async function readDocument(hf, folder, filename) {
    const result = await hf.read_document({ folder, filename, include_metadata: true });
    const { content, revision, final } = result ?? {};
    assert(content && typeof content === "object" && !Array.isArray(content), "a record is a JSON object", {
      filename,
      type: Array.isArray(content) ? "array" : typeof content
    });
    assert(typeof revision === "string", "read_document returns a revision", { filename, keys: Object.keys(result ?? {}) });
    return { content, revision, final: final === true };
  }
  async function writeRecords({ hf, folder, records, existing, coverage, today, finalizeAfterDays, log: log2 }) {
    const plan = (options) => planSync({ coverage, today, finalizeAfterDays, ...options });
    const actions = plan({ records, existing });
    log2.info("plan", summarize(actions));
    for (const action of actions.filter((a) => a.type !== "unchanged")) {
      log2.debug(`planned ${action.type} ${action.filename}${action.final ? " (final)" : ""}`, action.content && { status: action.content.status });
    }
    const done = [];
    const failed = [];
    const fail = (action, error, attempt) => {
      failed.push({ id: action.id, filename: action.filename, type: action.type, error: error.message, assertion: error.assertion, details: error.details });
      log2.warn(`${action.type} ${action.filename} failed${attempt}: ${error.message}`, error);
    };
    for (const action of actions) {
      try {
        done.push(await execute(hf, folder, action, log2));
      } catch (error) {
        if (!LOST_RACE.has(error.message)) {
          fail(action, error, "");
          continue;
        }
        log2.info(`${action.filename} changed while syncing (${error.message}); reading it again`);
        try {
          const doc = { ...existing.get(action.id), ...await readDocument(hf, folder, action.filename) };
          const [retry] = plan({ records: records.filter((r) => r.id === action.id), existing: /* @__PURE__ */ new Map([[action.id, doc]]) });
          if (retry) done.push(await execute(hf, folder, retry, log2));
        } catch (retryError) {
          fail(action, retryError, " on retry");
        }
      }
    }
    const madeFinal = done.filter((action) => action.type === "finalize" || action.final).length;
    return { ...summarize(done), madeFinal, failed };
  }
  async function execute(hf, folder, action, log2) {
    if (action.type === "unchanged") return action;
    if (action.content) assertValidRecord(action.content);
    const started = Date.now();
    const final = action.final ? { final: true } : {};
    let result;
    switch (action.type) {
      case "create":
        result = await hf.create_document({
          folder,
          filename: action.filename,
          content: action.content,
          exact_name: true,
          source_id: action.id,
          ...final
        });
        assert(CREATE_STATUSES.has(result?.status), "create_document reports created, duplicate or accepted", {
          filename: action.filename,
          status: result?.status
        });
        if (result.status === "duplicate") log2.warn(`${action.filename} was already stored with this content, though the listing didn't show it`);
        break;
      case "update":
      case "remove":
        result = await hf.replace_document({
          folder,
          filename: action.filename,
          expected_revision: action.revision,
          content: action.content,
          ...final
        });
        break;
      case "finalize":
        result = await hf.finalize_document({ folder, filename: action.filename, expected_revision: action.revision });
        break;
      default:
        assert(false, "action type is known", { type: action.type });
    }
    assert(result && typeof result === "object", `${action.type} returns a result object`, { filename: action.filename, type: typeof result });
    log2.debug(`${action.type} ${action.filename}${action.final ? " (final)" : ""}: ${result.status ?? "ok"} in ${Date.now() - started}ms`);
    return action;
  }

  // src/app.js
  var SETUP_ERRORS = /* @__PURE__ */ new Set(["permission_required", "invalid_token"]);
  var DETAILS_HINT = "click for details";
  var NOT_EXPANDED = Object.freeze({ pages: 0, stopped: "not-asked" });
  function createApp({
    hf,
    window: window2,
    gm,
    config,
    setupUrl,
    log: log2,
    environment = {},
    printReport = (text) => console.error(text),
    saveFile: saveFile2 = saveFile,
    clock = () => /* @__PURE__ */ new Date()
  }) {
    const { document: document2 } = window2;
    const badge = createBadge(document2, { onAction });
    let needsSetup = !hf;
    let running = null;
    let pending = null;
    let lastSignature = null;
    let timer = null;
    let problem = null;
    let printedProblem = null;
    let lastSync = null;
    let emptySince = null;
    let emptyRecheck = null;
    let busy = null;
    let headline = "";
    let reads = 0;
    const session = { syncs: 0, written: 0, downloads: 0, lastDownload: null };
    function start() {
      log2.info("watching Wallet", { ...environment, path: window2.location.pathname, connected: !!hf });
      if (hf) {
        gm.registerMenuCommand("Sync now", () => sync({ force: true }));
        gm.registerMenuCommand("Sync full history", () => sync({ force: true, fullHistory: true }));
      } else {
        gm.registerMenuCommand("Connect Homefolder", connect);
      }
      gm.registerMenuCommand("Download JSON", () => download());
      gm.registerMenuCommand("Download full history as JSON", () => download({ fullHistory: true }));
      gm.registerMenuCommand("Copy diagnostic report", copyReport);
      new window2.MutationObserver(schedule).observe(document2.body, { childList: true, subtree: true });
      return sync();
    }
    function schedule() {
      window2.clearTimeout(timer);
      timer = window2.setTimeout(() => sync(), config.debounceMs);
    }
    function onAction(id) {
      if (id === "connect") connect();
      else if (id === "sync") sync({ force: true });
      else if (id === "fullSync") sync({ force: true, fullHistory: true });
      else if (id === "download") download();
      else if (id === "fullDownload") download({ fullHistory: true });
      else if (id === "copy") copyReport();
    }
    function connect() {
      gm.openInTab(setupUrl, { active: true });
    }
    function show(state, message, title = message) {
      headline = message.replace(` · ${DETAILS_HINT}`, "");
      badge.show(state, message, title);
      refresh();
    }
    function refresh() {
      badge.setView(statusView({ headline, needsSetup, busy, lastSync, problem, session, folder: config.folder, now: clock() }));
    }
    function sync(options = {}) {
      if (running) {
        pending = { force: !!(pending?.force || options.force), fullHistory: !!(pending?.fullHistory || options.fullHistory) };
        return running;
      }
      return exclusive(() => run(options));
    }
    async function download(options = {}) {
      while (running) await running;
      return exclusive(() => saveDownload(options));
    }
    function exclusive(task) {
      running = task().finally(() => {
        running = null;
        if (pending) {
          const next = pending;
          pending = null;
          sync(next);
        }
      });
      return running;
    }
    async function run({ force = false, fullHistory = false }) {
      if (!isTransactionsList(window2.location)) {
        emptySince = null;
        badge.hide();
        return;
      }
      let stage = "find rows";
      const started = Date.now();
      try {
        const now = clock();
        const shown = scrapeTransactions(document2, now).transactions;
        if (shown.length === 0) return watchEmptyPage();
        emptySince = null;
        if (!force && signature(shown) === lastSignature) {
          badge.reveal();
          return;
        }
        if (needsSetup) {
          log2.info(`reading ${shown.length} row(s); Homefolder is not connected`, { force });
          stage = "read transactions";
          const { page: page2, warnings: warnings2 } = readPage(now, NOT_EXPANDED);
          lastSignature = signature(page2.records);
          lastSync = { at: now.toISOString(), durationMs: Date.now() - started, expansion: NOT_EXPANDED, stats: page2.stats, summary: summarizeRecords(page2.records), coverage: page2.coverage, result: null, folderTotals: null };
          reportOutcome(null, page2, warnings2, now);
          return;
        }
        log2.info(`sync started: ${shown.length} row(s) shown`, { force, fullHistory });
        busy = "Syncing";
        show("syncing", `Syncing ${shown.length} transactions…`);
        stage = "read Homefolder folder";
        const existing = await readFolder(hf, config.folder, log2);
        const newestStored = [...existing.values()].reduce((newest, doc) => newest === null || doc.date > newest ? doc.date : newest, null);
        stage = "load older transactions";
        const expansion = await expandHistory(document2, {
          now,
          log: log2,
          // Keep going until the page reaches a day that is already stored.
          shouldContinue: (oldest) => fullHistory || newestStored === null || oldest > newestStored,
          maxPages: fullHistory ? config.fullHistoryPages : config.autoExpandPages,
          timeoutMs: config.viewMoreTimeoutMs
        });
        log2.info(`loaded ${expansion.pages} more page(s); stopped: ${expansion.stopped}`, { newestStored });
        stage = "read transactions";
        const { page, warnings } = readPage(now, expansion);
        stage = "write to Homefolder";
        const result = await writeRecords({
          hf,
          folder: config.folder,
          records: page.records,
          existing,
          coverage: page.coverage,
          today: localIsoDate(now),
          finalizeAfterDays: config.finalizeAfterDays,
          log: log2
        });
        lastSignature = signature(page.records);
        const storedFinal = [...existing.values()].filter((doc) => doc.final).length;
        lastSync = {
          at: now.toISOString(),
          durationMs: Date.now() - started,
          expansion,
          stats: page.stats,
          summary: summarizeRecords(page.records),
          coverage: page.coverage,
          result,
          folderTotals: { total: existing.size + result.create, final: storedFinal + result.madeFinal }
        };
        session.syncs++;
        session.written += result.create + result.update + result.remove + result.finalize;
        busy = null;
        log2.info(`sync done in ${lastSync.durationMs}ms`, { ...result, failed: result.failed.length });
        reportOutcome(result, page, warnings, now);
      } catch (error) {
        if (SETUP_ERRORS.has(error.message)) {
          log2.warn(`Homefolder is not set up (${error.message}); reading the page without syncing`);
          needsSetup = true;
          pending = { force: true, fullHistory: !!pending?.fullHistory };
          return;
        }
        raise("error", describeProblem(stage, error), `${describeError(error, config.folder)} · ${DETAILS_HINT}`);
      } finally {
        settle();
      }
    }
    async function saveDownload({ fullHistory = false }) {
      let stage = "find rows";
      try {
        const now = clock();
        busy = "Preparing the download";
        show("syncing", fullHistory ? "Loading every transaction…" : "Preparing the download…");
        let expansion = NOT_EXPANDED;
        if (fullHistory) {
          stage = "load older transactions";
          expansion = await expandHistory(document2, { now, log: log2, shouldContinue: () => true, maxPages: config.fullHistoryPages, timeoutMs: config.viewMoreTimeoutMs });
          log2.info(`loaded ${expansion.pages} more page(s) for the download; stopped: ${expansion.stopped}`);
        }
        stage = "read transactions";
        const { page, warnings } = readPage(now, expansion);
        if (page.records.length === 0) {
          raise(
            "warning",
            { stage: "find transactions to download", message: "the page shows no transactions it could read", details: page.stats },
            `Nothing to download · ${DETAILS_HINT}`
          );
          return;
        }
        stage = "prepare the download";
        const file = exportFile(page.records, { prefix: config.exportPrefix });
        saveFile2(window2, file.filename, file.text);
        session.downloads++;
        session.lastDownload = { filename: file.filename, count: file.count, at: now.toISOString() };
        log2.info(`downloaded ${file.filename}: ${file.count} transaction(s), ${file.text.length} chars`);
        busy = null;
        const downloaded = `Downloaded ${plural(file.count, "transaction")}`;
        if (page.failures.length || warnings.length) {
          raise("warning", partialReadProblem(page, warnings, "left out of the download"), `${downloaded} · ${issuesText(page, warnings)} · ${DETAILS_HINT}`);
        } else {
          problem = null;
          show("ok", downloaded, `Saved as ${file.filename} in your downloads folder`);
        }
      } catch (error) {
        raise("error", describeProblem(stage, error), `Download failed · ${DETAILS_HINT}`);
      } finally {
        settle();
      }
    }
    function settle() {
      if (busy) {
        busy = null;
        refresh();
      }
    }
    function readPage(now, expansion) {
      const page = scrapePage(document2, now, { inlineFresh: reads === 0 });
      reads++;
      log2.info("page read", { ...page.stats, coverage: page.coverage });
      for (const note of page.notes) log2.debug(`inline snapshot is older than the list: ${note}`);
      for (const record of page.records) {
        log2.debug(`row ${record.id} ${record.date} ${record.status}${record.transacted_at ? " +inline" : ""}${record.category_id ? ` ${record.category_id}` : ""}`);
      }
      const warnings = [...page.warnings];
      if (expansion.stopped === "timeout") warnings.push(`clicked View more but no rows appeared within ${config.viewMoreTimeoutMs}ms`);
      for (const failure of page.failures) log2.warn(`could not read a transaction: ${failure.message}`, failure);
      for (const warning of warnings) log2.warn(warning);
      return { page, warnings };
    }
    function watchEmptyPage() {
      emptySince ??= Date.now();
      const waited = Date.now() - emptySince;
      if (waited < config.emptyPageTimeoutMs) {
        log2.debug(`no transaction rows yet; checking again in ${config.emptyPageTimeoutMs - waited}ms`);
        window2.clearTimeout(emptyRecheck);
        emptyRecheck = window2.setTimeout(() => sync(), config.emptyPageTimeoutMs - waited + 50);
        return;
      }
      const { rows, detailsLinksAnywhere } = pageFingerprint(document2);
      raise(
        "warning",
        {
          stage: "find rows",
          message: `no transaction rows found after ${waited}ms`,
          assertion: 'the list has rows matching [data-id="transaction-item"]',
          details: { rows, detailsLinksAnywhere }
        },
        `No transactions found on this page · ${DETAILS_HINT}`
      );
    }
    function reportOutcome(result, page, warnings, now) {
      const changes = result ? [
        result.create && `${result.create} new`,
        result.update && `${result.update} updated`,
        result.remove && `${result.remove} removed`,
        result.finalize && `${result.finalize} made final`
      ].filter(Boolean) : [];
      const read = `${page.stats.parsed} read`;
      const saved = result ? changes.length ? changes.join(", ") : "up to date" : "ready to download";
      if (result?.failed.length) {
        raise(
          "error",
          { stage: "write to Homefolder", message: `${plural(result.failed.length, "write")} failed`, failed: result.failed },
          `${read} · ${result.failed.length} failed to save · ${DETAILS_HINT}`
        );
      } else if (page.failures.length || warnings.length) {
        raise("warning", partialReadProblem(page, warnings, result ? "not saved" : "left out of downloads"), `${read} · ${saved} · ${issuesText(page, warnings)} · ${DETAILS_HINT}`);
      } else {
        problem = null;
        const time = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
        show("ok", `${read} · ${saved}`, result ? `Synced to ${config.folder} at ${time}` : `Read at ${time}; open the panel to download them`);
      }
    }
    function raise(state, details, message) {
      problem = { ...details, at: clock().toISOString() };
      log2[state === "error" ? "error" : "warn"](`problem during "${problem.stage}": ${problem.message}`, problem);
      show(state, message, `${problem.stage}: ${problem.assertion ?? problem.message}
${DETAILS_HINT}`);
      const key = JSON.stringify([problem.stage, problem.message, problem.assertion]);
      if (key !== printedProblem) {
        printedProblem = key;
        printReport(`[wallet-export] Something went wrong. Copy everything between the dashed lines, or use "Copy diagnostic report" in the userscript menu:
${buildReport()}`);
      }
    }
    function buildReport() {
      return formatReport({
        environment: {
          ...environment,
          generatedAt: clock().toISOString(),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          userAgent: window2.navigator.userAgent,
          url: window2.location.origin + window2.location.pathname,
          folder: config.folder,
          connected: !needsSetup
        },
        problem,
        // Without the panel's spending totals and card names: the report must stay shareable.
        lastSync: lastSync && { ...lastSync, summary: void 0, statuses: lastSync.summary.statuses, cards: lastSync.summary.cards.length },
        downloads: session.downloads,
        fingerprint: pageFingerprint(document2),
        trail: log2.trail()
      });
    }
    async function copyReport() {
      const text = buildReport();
      try {
        if (typeof gm.setClipboard === "function") await gm.setClipboard(text, "text");
        else await window2.navigator.clipboard.writeText(text);
        log2.info(`diagnostic report copied (${text.length} chars)`);
        if (badge.state) badge.show(badge.state.state, "Diagnostic report copied", badge.state.title);
      } catch (error) {
        log2.warn(`could not copy the report (${error.message}); printing it instead`);
        printReport(text);
      }
      return text;
    }
    return { start, sync, download, badge, buildReport, copyReport };
  }
  function signature(items) {
    return items.map((item) => `${item.id}:${item.status}`).join(",");
  }
  function partialReadProblem(page, warnings, whatHappened) {
    return {
      stage: page.failures.length ? "read every row" : "check the page",
      title: page.failures.length ? void 0 : "Something on the page looked wrong",
      message: [
        page.failures.length && `${plural(page.failures.length, "row")} couldn't be read and ${page.failures.length === 1 ? "was" : "were"} ${whatHappened}`,
        warnings.length && plural(warnings.length, "warning")
      ].filter(Boolean).join("; "),
      failures: page.failures,
      warnings
    };
  }
  function issuesText(page, warnings) {
    return [page.failures.length && `${page.failures.length} unreadable`, warnings.length && plural(warnings.length, "warning")].filter(Boolean).join(", ");
  }
  function plural(count, noun) {
    return `${count} ${noun}${count === 1 ? "" : "s"}`;
  }
  function describeError(error, folder) {
    if (error.name === "AssertionError") return "Wallet's page or data changed";
    switch (error.message) {
      case "permission_pending":
        return "Waiting for approval in Homefolder";
      case "forbidden":
        return `Homefolder denied access to ${folder}`;
      case "rate_limited":
        return "Homefolder is busy";
      case "assertion_failed":
        return "Homefolder answered unexpectedly";
      default:
        return `Sync failed: ${error.message}`;
    }
  }

  // src/config.js
  var CONFIG = Object.freeze({
    // To use a self-hosted Homefolder, change this together with @require and @connect in the
    // userscript header (scripts/build.js).
    homefolderOrigin: "https://homefolder.ai",
    // The setup link is <homefolderOrigin>/connect/<scriptId>.
    scriptId: "google-wallet",
    scriptName: "Google Wallet export",
    folder: "finance/expenses/google-wallet",
    // Posted transactions this many days old are written final. Until then, Wallet may still
    // revise them, e.g. when the bank cleans up the merchant name.
    finalizeAfterDays: 7,
    // Downloads are named <exportPrefix>.<from>_<to>.json.
    exportPrefix: "google-wallet",
    // When the page doesn't reach back to the newest stored transaction, "View more" is clicked
    // up to this many times (20 transactions each) on an ordinary sync.
    autoExpandPages: 5,
    // The cap for "Sync full history" and "Download full history".
    fullHistoryPages: 200,
    // Wallet re-renders in bursts; changes are synced once the page has been still this long.
    debounceMs: 1500,
    viewMoreTimeoutMs: 15e3,
    // A transactions page still without rows after this long is reported as a probable layout change.
    emptyPageTimeoutMs: 2e4,
    // What reaches the console. Chrome shows "debug" only with the Verbose level selected. The
    // diagnostic report's log keeps every level regardless.
    logLevel: "debug"
  });
  var PERMISSIONS = Object.freeze([
    { folder: CONFIG.folder, scope: "exact", operations: ["list", "read", "create", "modify"] }
  ]);
  var SETUP_URL = `${CONFIG.homefolderOrigin}/connect/${CONFIG.scriptId}`;

  // src/main.js
  var log = createLogger({ tag: "wallet-export", level: CONFIG.logLevel });
  (async () => {
    const environment = {
      script: `${GM.info?.script?.name ?? "google-wallet-export"} ${GM.info?.script?.version ?? "unknown version"}`,
      manager: `${GM.info?.scriptHandler ?? "unknown manager"} ${GM.info?.version ?? ""}`.trim(),
      homefolderClient: typeof Homefolder === "object" ? `${Homefolder.version ?? "?"} (protocol ${Homefolder.protocol_version ?? "?"})` : "missing"
    };
    let hf = null;
    try {
      hf = await Homefolder.connectInstalled(CONFIG.homefolderOrigin, CONFIG.scriptId, {
        scriptName: CONFIG.scriptName,
        permissions: PERMISSIONS,
        log_level: "debug",
        // The client tags its own entries "[homefolder]" and logs names and sizes, never content.
        logger: log.withTag(null)
      });
    } catch (error) {
      log.error("could not connect to Homefolder", error);
    }
    if (window.location.hostname !== "wallet.google.com") return;
    try {
      await createApp({ hf, window, gm: GM, config: CONFIG, setupUrl: SETUP_URL, log, environment }).start();
    } catch (error) {
      log.error("the script failed to start", error);
      console.error(`[wallet-export] The script failed to start. Copy everything between the dashed lines:
${formatReport({
        environment: { ...environment, url: window.location.origin + window.location.pathname, userAgent: navigator.userAgent },
        problem: describeProblem("start", error),
        fingerprint: safely(() => pageFingerprint(document)),
        trail: log.trail()
      })}`);
    }
  })();
  function safely(fn) {
    try {
      return fn();
    } catch (error) {
      return { unavailable: error.message };
    }
  }
})();
