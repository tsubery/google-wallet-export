import { ITEM_SELECTOR, findViewMoreButton, scrapeTransactions } from "./dom.js";
import { embeddedTransactions } from "./embedded.js";
import { addDays, localIsoDate } from "./dates.js";
import { buildRecord } from "./record.js";

// Only the list itself: other Wallet pages, including a transaction's details, are ignored.
export function isTransactionsList(location) {
  return location.hostname === "wallet.google.com" && /^\/wallet\/plaid\/transactions\/?$/.test(location.pathname);
}

/**
 * Records for every transaction on the page, and how far back the page is complete.
 * Coverage is withheld if any row failed to parse: a missing row would otherwise look removed.
 *
 * `warnings` are sanity checks that don't stop the sync but usually mean Wallet changed: rows
 * out of date order (a misread date), dates in the future, rows listed twice, inline data that
 * disagrees with or doesn't match the list.
 *
 * The inline data is a snapshot from page load. Once Wallet has re-rendered the list (pass
 * `inlineFresh: false`), a charge may have posted or vanished since, so disagreements with the
 * snapshot become `notes` rather than warnings. Disagreeing inline data is never used either way.
 */
export function scrapePage(document, now, { inlineFresh = true } = {}) {
  const listed = scrapeTransactions(document, now);
  const inline = embeddedTransactions([...document.scripts].map(script => script.textContent));

  const warnings = [];
  const notes = [];
  const inlineIssues = inlineFresh ? warnings : notes;
  const records = listed.transactions.map(transaction => {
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
      enriched: records.filter(record => record.transacted_at).length,
      inlineBlocks: inline.blocks.map(block => `${block.key}:${block.holdsTransactions ? block.entries : "-"}`).join(" "),
    },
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
  for (const t of transactions.filter(t => t.date > tomorrow)) warnings.push(`${t.id} is dated ${t.date}, after tomorrow`);
  if (listed.duplicates.length) warnings.push(`listed more than once: ${listed.duplicates.join(", ")}`);
  return warnings;
}

function unmatchedInline(listed, inline) {
  const shown = new Set(listed.transactions.map(t => t.id));
  const unmatched = [...inline.transactions.keys()].filter(id => !shown.has(id));
  if (unmatched.length === 0 || listed.failures.length > 0) return null;
  return `inline data has ${unmatched.length} transaction(s) the list doesn't show: ${unmatched.slice(0, 5).join(", ")}`;
}

export function oldestDate(items) {
  return items.reduce((oldest, item) => (oldest === null || item.date < oldest ? item.date : oldest), null);
}

/**
 * Clicks "View more transactions" while `shouldContinue(oldestDateShown)` holds, up to
 * `maxPages` times. Returns how many pages were added and why it stopped: "reached" (the
 * condition no longer holds), "no-button", "max-pages" or "timeout" (clicked, nothing loaded).
 */
export async function expandHistory(document, { now, shouldContinue, maxPages, timeoutMs, log }) {
  let pages = 0;
  const count = () => document.querySelectorAll(ITEM_SELECTOR).length;

  while (true) {
    const oldest = oldestDate(scrapeTransactions(document, now).transactions);
    if (!shouldContinue(oldest)) return done("reached", { oldest });
    if (pages >= maxPages) return done("max-pages", { oldest });
    const button = findViewMoreButton(document);
    if (!button) return done("no-button", { oldest });

    const before = count();
    const started = Date.now();
    log.debug(`clicking View more (page ${pages + 1}, ${before} rows, oldest ${oldest})`);
    button.click();
    if (!(await waitFor(document, () => count() > before, timeoutMs))) return done("timeout", { oldest, rows: before, waitedMs: timeoutMs });
    pages++;
    log.debug(`View more loaded ${count() - before} rows in ${Date.now() - started}ms`);
  }

  function done(stopped, details) {
    log.debug(`stopped loading older transactions: ${stopped}`, { pages, ...details });
    return { pages, stopped };
  }
}

function waitFor(document, condition, timeoutMs) {
  const { MutationObserver, setTimeout, clearTimeout } = document.defaultView;
  return new Promise(resolve => {
    const finish = result => {
      observer.disconnect();
      clearTimeout(timer);
      resolve(result);
    };
    const observer = new MutationObserver(() => condition() && finish(true));
    const timer = setTimeout(() => finish(false), timeoutMs);
    observer.observe(document.body, { childList: true, subtree: true });
    if (condition()) finish(true);
  });
}
