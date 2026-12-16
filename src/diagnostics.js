import { ITEM_SELECTOR, findViewMoreButton } from "./dom.js";
import { embeddedTransactions } from "./embedded.js";
import { errorFields, isError } from "./log.js";
import { redactText, rowSkeleton } from "./redact.js";

/**
 * What the page looks like to the parser: counts for each selector it relies on, the inline
 * data blocks, and the redacted markup of one row. Enough to tell which assumption broke.
 */
export function pageFingerprint(document) {
  const rows = [...document.querySelectorAll(ITEM_SELECTOR)];
  const inline = embeddedTransactions([...document.scripts].map(script => script.textContent));
  const sampleRow = rows[0] ?? document.querySelector('a[href*="transactions/"]')?.closest("li") ?? null;

  return {
    path: document.location?.pathname ?? null,
    readyState: document.readyState,
    title: document.title,
    headings: [...document.querySelectorAll("h1, h2")].slice(0, 5).map(h => redactText(h.textContent.trim()).slice(0, 120)),
    rows: rows.length,
    rowsWithDetailsLink: rows.filter(row => row.querySelector('a[href*="transactions/"]')).length,
    rowsWithLabel: rows.filter(row => row.querySelector("a[aria-label]")).length,
    detailsLinksAnywhere: document.querySelectorAll('a[href*="transactions/"]').length,
    viewMoreButton: findViewMoreButton(document) !== null,
    inlineBlocks: inline.blocks,
    inlineTransactions: inline.transactions.size,
    sampleRow: sampleRow ? rowSkeleton(sampleRow) : null,
  };
}

/** A problem worth reporting: where it happened and what was expected. */
export function describeProblem(stage, error) {
  const fields = isError(error) ? errorFields(error) : { message: String(error) };
  return { stage, ...fields };
}

/**
 * The plain-text report a user can paste into an issue. Everything in it is redacted at the
 * source: problems and log entries name ids, dates, counts and shapes only.
 */
export function formatReport({ environment, problem, lastSync, fingerprint, trail }) {
  const body = { ...environment, problem: problem ?? null, lastSync: lastSync ?? null, page: fingerprint, log: trail };
  return [
    "----- google-wallet-export diagnostic report -----",
    JSON.stringify(body, (_key, value) => (typeof value === "bigint" ? String(value) : value), 2),
    "----- end of report -----",
  ].join("\n");
}
