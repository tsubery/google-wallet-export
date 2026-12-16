import { assert } from "./assert.js";
import { redactText } from "./redact.js";

// Amounts are kept as decimal strings ("2050.00") so no value ever passes through a float.
const DISPLAY_AMOUNT = /^([+\-\u2212])?\s*([^\d\s.,+\-\u2212]*)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

// Only used when the page carries no ISO currency code for a transaction.
const CURRENCY_BY_SYMBOL = { $: "USD", "€": "EUR", "£": "GBP" };

/** "$2,050.00" → { amount: "2050.00", symbol: "$", sign: "" } */
export function parseDisplayAmount(text) {
  const match = DISPLAY_AMOUNT.exec(String(text).trim());
  assert(match, "amount looks like $1,234.56", { text: redactText(text) });

  const [, sign = "", symbol, whole, fraction = ""] = match;
  return { amount: canonicalDecimal(whole.replaceAll(",", ""), fraction), symbol, sign: sign === "+" ? "+" : sign ? "-" : "" };
}

/** Google's money message: whole units plus nanos (billionths). */
export function amountFromUnitsAndNanos(units, nanos = 0) {
  assert(/^\d+$/.test(String(units)), "units is a non-negative integer", { type: typeof units, text: redactText(units) });
  assert(Number.isInteger(nanos) && nanos >= 0 && nanos < 1e9, "nanos is an integer in [0, 1e9)", { type: typeof nanos });
  return canonicalDecimal(String(units), String(nanos).padStart(9, "0"));
}

export function currencyForSymbol(symbol) {
  return CURRENCY_BY_SYMBOL[symbol] ?? null;
}

// At least two decimals, no leading zeros and no trailing zeros past the cents, so equal amounts
// from either source compare equal as strings.
function canonicalDecimal(whole, fraction) {
  const units = whole.replace(/^0+(?=\d)/, "");
  const digits = fraction.padEnd(2, "0");
  return `${units}.${digits.slice(0, 2)}${digits.slice(2).replace(/0+$/, "")}`;
}
