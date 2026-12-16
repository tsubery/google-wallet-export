// What diagnostics may say about page content: its structure, not the user's transactions.

const KEPT_ATTRIBUTES = ["data-id", "role", "jsname", "class", "href", "aria-label", "src"];
const VOID = new Set(["img", "br", "hr", "input", "meta", "link", "source", "wbr"]);

// Words that carry the structure of Wallet's labels and none of the user's data.
const KEEP = new Set(
  ("jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september " +
    "october november december today yesterday on at in of to for this the and ending open view more information " +
    "transaction transactions pending posted declined refund refunded returned reversed canceled cancelled authorized " +
    "authorization credit debit card visa mastercard amex american express discover account usd plaid linked")
    .split(" "),
);

/**
 * "Blue Bottle on Dec 15, $4.50, Pending, Visa ending in 4 2 4 2" →
 * "Xxxx Xxxxxx on Dec 99, $9.99, Pending, Visa ending in 9 9 9 9". Digits become 9, words
 * outside KEEP become x's of the same case and length, punctuation stays, and invisible or
 * unusual spaces are spelled out (⟨U+2006⟩), since a changed space is a classic breakage.
 */
export function redactText(text) {
  return String(text)
    .replace(/\d/g, "9")
    .replace(/\p{L}+/gu, word => (KEEP.has(word.toLowerCase()) ? word : word.replace(/\p{Lu}/gu, "X").replace(/[^X]/gu, "x")))
    .replace(/[^\S ]|[\u00a0\u2000-\u200f\u2028-\u202f\u205f\u3000\ufeff]/gu, char => (char === "\n" ? "⏎" : `⟨U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}⟩`));
}

/**
 * The type layout of a value without its contents, e.g. ["string(3)", "number", "array(2)"].
 * Shows where fields moved in Wallet's positional data.
 */
export function shapeOf(value, depth = 1) {
  if (value === null) return "null";
  if (Array.isArray(value)) return depth > 0 ? value.map(item => shapeOf(item, depth - 1)) : `array(${value.length})`;
  if (typeof value === "string") return `string(${value.length})`;
  if (typeof value === "object") return depth > 0 ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shapeOf(v, depth - 1)])) : "object";
  return typeof value;
}

/**
 * Markup of `element` with every text and label redacted and only the attributes the parser
 * cares about. Minified class names stay: they are Wallet's, not the user's.
 */
export function rowSkeleton(element, budget = { left: 3000 }) {
  if (budget.left <= 0) return "";
  if (element.nodeType === 3) return take(budget, redactText(element.textContent.replace(/\s+/g, " ")));
  if (element.nodeType !== 1) return "";

  const tag = element.tagName.toLowerCase();
  const attributes = KEPT_ATTRIBUTES.filter(name => element.hasAttribute(name))
    .map(name => ` ${name}="${attributeValue(name, element.getAttribute(name))}"`)
    .join("");
  let out = take(budget, `<${tag}${attributes}>`);
  if (VOID.has(tag)) return out;
  for (const child of element.childNodes) out += rowSkeleton(child, budget);
  return out + take(budget, `</${tag}>`);
}

function attributeValue(name, value) {
  if (name === "aria-label") return redactText(value);
  if (name === "href") return value.replace(/transactions\/([^/?#]+)/, (_m, id) => `transactions/{id: ${id.length} chars}`);
  // Category icons are shared Google assets; anything else may be the merchant's logo.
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
