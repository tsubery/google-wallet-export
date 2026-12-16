// Builds pages shaped like Wallet's Plaid transaction list, with made-up data. The markup keeps
// what the parser relies on (item marker, details link, aria-label, category icon, inline data
// scripts) and enough of Wallet's minified wrappers to keep the selectors honest.
import { JSDOM } from "jsdom";

export const PAGE_URL = "https://wallet.google.com/wallet/plaid/transactions";
const ICONS = "https://www.gstatic.com/pay/images/category_icons/";
const VISA = { network: "Visa", ending: "4242" };
const MASTERCARD = { network: "Mastercard", ending: "5454" };

/** Wallet shows these on Dec 16, 2026, newest first. */
export const NOW = new Date(2026, 11, 16, 12, 0, 0);

export const TRANSACTIONS = [
  {
    id: "CAbc123-blue_1", merchant: "Blue Bottle Coffee", label: "Dec 15", amount: "$4.50", pending: true, card: VISA,
    icon: "food_drink_new_small_lt", time: "2026-12-15T15:30:00Z", description: "BLUE BOTTLE COFFEE SAN FRANCISCO CA",
    place: ["1 Ferry Building, San Francisco, CA", [37.7955, -122.3937]],
  },
  {
    id: "CDef456-pharm2", merchant: "Corner Pharmacy", label: "Dec 14", amount: "$18.20", pending: true, card: VISA,
    icon: "health_small_lt", time: "2026-12-14T19:02:11Z", description: "CORNER PHARMACY #12 OAKLAND CA",
  },
  {
    // Shown with the merchant's logo, so only the inline data names its category.
    id: "CGhi789-hotel3", merchant: "Harbor Hotel & Suites", label: "Dec 13", amount: "$1,240.00", pending: true,
    card: VISA, logo: true, icon: "travel_small_lt", time: "2026-12-13T22:45:00Z", description: "HARBOR HOTEL SEATTLE WA",
  },
  {
    id: "CJkl012-main_4", merchant: "Shop on Main", label: "Dec 12", amount: "$32.10", pending: false, card: VISA,
    icon: "shopping_small_lt", time: "2026-12-12T17:10:00Z", description: "SHOP ON MAIN PORTLAND OR",
  },
  {
    id: "CMno345-groc_5", merchant: "Green Grocer", label: "Dec 8", amount: "$57.03", pending: false, card: MASTERCARD,
    icon: "food_drink_new_small_lt", time: "2026-12-08T20:00:00Z", description: "GREEN GROCER BERKELEY CA",
  },
  {
    id: "CPqr678-park_6", merchant: "City Parking", label: "Dec 1", amount: "$12.00", pending: false, card: VISA,
    icon: "transportation_small_lt", time: "2026-12-01T09:15:00Z", description: "CITY PARKING SF CA",
  },
];

export function transaction(id) {
  return TRANSACTIONS.find(t => t.id === id);
}

export function itemHtml(t) {
  const status = t.pending ? "\n, Pending," : "\n,";
  const digits = [...t.card.ending].join("\u2006");
  const label = `${t.merchant} on ${t.label}, ${t.amount}${status} ${t.card.network}\u2006ending in\u2006${digits}.   Open to view more information on this transaction`;
  const image = t.logo ? "https://encrypted-tbn1.gstatic.com/images?q=tbn:logo" : `${ICONS}${t.icon}.png`;
  return `<li jsname="OXQu7e"><div jscontroller="OJlZFd" data-id="transaction-item"><div class="K4vxLd-WsjYwc">` +
    `<div class="d5NbRd-EScbFb-JIbuQc"><a class="d5NbRd-EScbFb-JIbuQc-hSRGPd" href="./transactions/${t.id}" aria-label="${escape(label)}">` +
    `<div class="pdeBEb"><div class="inF0ed"><img src="${image}" alt="" role="presentation"></div>` +
    `<div class="NiAqk"><div class="gmqVkf"><div class="bMyU8b"><span class="D6LvB">${escape(t.merchant)}</span><span class="GerF6d">${t.label}</span></div>` +
    `<div class="vDsjnb"><span class="hrfNe">${t.amount}</span>${t.pending ? '<span class="hB2Nzb">Pending</span>' : ""}</div></div>` +
    `<div class="eJmw7d"><span class="W7I4zc">${t.card.network} •••• ${t.card.ending}</span></div></div></div></a></div></div></div></li>`;
}

/** The positional record Wallet inlines for a transaction. */
export function inlineRecord(t) {
  const [units, cents] = t.amount.replace(/[$,]/g, "").split(".");
  const money = Number(cents) ? ["USD", Number(units), Number(cents) * 1e7] : ["USD", Number(units)];
  const icon = `${ICONS}${t.icon}.png`;
  const merchant = ["MID", t.merchant, null, null, t.place ?? [null, []], "", "", "", null, [icon, ["", "689F38", "FFFFFF"]], null, null, [icon]];
  const card = [`${t.card.network} •••• ${t.card.ending}`, "https://lh3.googleusercontent.com/card", "1234", null, "CARD", null, null, `${t.card.network} ending in ${t.card.ending}`];
  return [t.id, money, merchant, [Date.parse(t.time) / 1000], card, t.pending ? 2 : 1, "ref", t.description, 1, [2, 9], null, t.merchant];
}

/** An AF_initDataCallback script as Wallet serves it, or as a pretty-printer saves it. */
export function inlineScript(records, { pretty = false } = {}) {
  const data = [records, [[null, "cursor"], "GgIQBA=="]];
  if (!pretty) return `AF_initDataCallback({key: 'ds:1', hash: '2', data:${JSON.stringify(data)}, sideChannel: {}});`;

  // Prettier-style: double-quoted keys and trailing commas after the last element of every array.
  const json = JSON.stringify(data, null, 2).replace(/(\S)(\n\s*\])/g, "$1,$2");
  return `AF_initDataCallback({\n  key: "ds:1",\n  hash: "2",\n  data: ${json},\n  sideChannel: {},\n});`;
}

export function walletPageHtml({ transactions = TRANSACTIONS, inline = transactions, viewMore = true, pretty = false } = {}) {
  const script = inline.length ? `<script class="ds:1">${inlineScript(inline.map(inlineRecord), { pretty })}</script>` : "";
  const button = viewMore
    ? '<div class="ZPrxf"><div jsname="lTcyBc"><div class="d5NbRd-EScbFb-JIbuQc" tabindex="0" role="button"><div class="QL5mPd"><span class="VImLXb">View more transactions</span></div></div></div></div>'
    : "";
  return `<!doctype html><html lang="en"><head><base href="https://wallet.google.com/wallet/"><title>Plaid-linked account transactions</title></head>` +
    `<body><main><h1>Plaid-linked account transactions</h1><ul class="gBxjse">${transactions.map(itemHtml).join("")}</ul>${button}</main>` +
    `<script>AF_initDataCallback({key: 'ds:0', hash: '1', data:[[[2],[4]]], sideChannel: {}});</script>${script}</body></html>`;
}

export function walletDom(options = {}, { url = PAGE_URL } = {}) {
  return new JSDOM(walletPageHtml(options), { url, pretendToBeVisual: true });
}

/**
 * Makes the page's "View more transactions" button append the next batch from `pages`, the way
 * Wallet does after its request returns. The button disappears with the last batch.
 */
export function serveMorePages(document, pages) {
  const button = document.querySelector('[role="button"]');
  const list = document.querySelector("ul");
  button.addEventListener("click", () => {
    const batch = pages.shift();
    setTimeout(() => {
      if (batch) list.insertAdjacentHTML("beforeend", batch.map(itemHtml).join(""));
      if (!pages.length) button.closest(".ZPrxf").remove();
    }, 5);
  });
}

function escape(text) {
  return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}
