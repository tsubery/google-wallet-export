import { createBadge } from "./badge.js";
import { localIsoDate } from "./dates.js";
import { describeProblem, formatReport, pageFingerprint } from "./diagnostics.js";
import { scrapeTransactions } from "./dom.js";
import { exportFile, saveFile as browserSaveFile } from "./export.js";
import { expandHistory, isTransactionsList, scrapePage } from "./page.js";
import { summarizeRecords } from "./stats.js";
import { statusView } from "./status.js";
import { readFolder, writeRecords } from "./sync.js";

const SETUP_ERRORS = new Set(["permission_required", "invalid_token"]);
const DETAILS_HINT = "click for details";
const NOT_EXPANDED = Object.freeze({ pages: 0, stopped: "not-asked" });

/**
 * Watches Wallet's transaction list and reads it whenever it changes. With a connected
 * Homefolder client (`hf`) each read is also synced to the folder; without one the script only
 * reads, and the transactions leave the page when the user downloads them as JSON.
 *
 * The chip sums up the last sync; clicking it opens a panel with the figures (statusView) and
 * the actions. Anything unexpected becomes a "problem": the chip turns amber or red, the panel
 * explains it and offers a redacted diagnostic report, and the report is printed to the console
 * once per distinct problem.
 */
export function createApp({
  hf, window, gm, config, setupUrl, log, environment = {},
  printReport = text => console.error(text), saveFile = browserSaveFile, clock = () => new Date(),
}) {
  const { document } = window;
  const badge = createBadge(document, { onAction });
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
  // What the script is doing right now, for the panel, e.g. "Syncing"; null when idle.
  let busy = null;
  let headline = "";
  // Pages read this visit. Only the first read can trust the inline snapshot to match the list.
  let reads = 0;
  const session = { syncs: 0, written: 0, downloads: 0, lastDownload: null };

  function start() {
    log.info("watching Wallet", { ...environment, path: window.location.pathname, connected: !!hf });
    if (hf) {
      gm.registerMenuCommand("Sync now", () => sync({ force: true }));
      gm.registerMenuCommand("Sync full history", () => sync({ force: true, fullHistory: true }));
    } else {
      gm.registerMenuCommand("Connect Homefolder", connect);
    }
    gm.registerMenuCommand("Download JSON", () => download());
    gm.registerMenuCommand("Download full history as JSON", () => download({ fullHistory: true }));
    gm.registerMenuCommand("Copy diagnostic report", copyReport);
    new window.MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    return sync();
  }

  function schedule() {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => sync(), config.debounceMs);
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

  /** Runs one sync at a time; requests made meanwhile are merged into a single follow-up run. */
  function sync(options = {}) {
    if (running) {
      pending = { force: !!(pending?.force || options.force), fullHistory: !!(pending?.fullHistory || options.fullHistory) };
      return running;
    }
    return exclusive(() => run(options));
  }

  /** Downloads wait their turn: a sync may be clicking "View more" on the same page. */
  async function download(options = {}) {
    while (running) await running;
    return exclusive(() => saveDownload(options));
  }

  // Tasks never reject: each reports its own failures as a problem.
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
    if (!isTransactionsList(window.location)) {
      emptySince = null;
      badge.hide();
      return;
    }

    let stage = "find rows";
    const started = Date.now();
    try {
      const now = clock();
      const shown = scrapeTransactions(document, now).transactions;
      if (shown.length === 0) return watchEmptyPage();
      emptySince = null;
      if (!force && signature(shown) === lastSignature) {
        badge.reveal(); // Back from a details page to an unchanged list.
        return;
      }

      if (needsSetup) {
        log.info(`reading ${shown.length} row(s); Homefolder is not connected`, { force });
        stage = "read transactions";
        const { page, warnings } = readPage(now, NOT_EXPANDED);
        lastSignature = signature(page.records);
        lastSync = { at: now.toISOString(), durationMs: Date.now() - started, expansion: NOT_EXPANDED, stats: page.stats, summary: summarizeRecords(page.records), coverage: page.coverage, result: null, folderTotals: null };
        reportOutcome(null, page, warnings, now);
        return;
      }

      log.info(`sync started: ${shown.length} row(s) shown`, { force, fullHistory });
      busy = "Syncing";
      show("syncing", `Syncing ${shown.length} transactions…`);

      stage = "read Homefolder folder";
      const existing = await readFolder(hf, config.folder, log);
      const newestStored = [...existing.values()].reduce((newest, doc) => (newest === null || doc.date > newest ? doc.date : newest), null);

      stage = "load older transactions";
      const expansion = await expandHistory(document, {
        now,
        log,
        // Keep going until the page reaches a day that is already stored.
        shouldContinue: oldest => fullHistory || newestStored === null || oldest > newestStored,
        maxPages: fullHistory ? config.fullHistoryPages : config.autoExpandPages,
        timeoutMs: config.viewMoreTimeoutMs,
      });
      log.info(`loaded ${expansion.pages} more page(s); stopped: ${expansion.stopped}`, { newestStored });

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
        log,
      });
      lastSignature = signature(page.records);
      const storedFinal = [...existing.values()].filter(doc => doc.final).length;
      lastSync = {
        at: now.toISOString(),
        durationMs: Date.now() - started,
        expansion,
        stats: page.stats,
        summary: summarizeRecords(page.records),
        coverage: page.coverage,
        result,
        folderTotals: { total: existing.size + result.create, final: storedFinal + result.madeFinal },
      };
      session.syncs++;
      session.written += result.create + result.update + result.remove + result.finalize;
      busy = null;
      log.info(`sync done in ${lastSync.durationMs}ms`, { ...result, failed: result.failed.length });
      reportOutcome(result, page, warnings, now);
    } catch (error) {
      if (SETUP_ERRORS.has(error.message)) {
        log.warn(`Homefolder is not set up (${error.message}); reading the page without syncing`);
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
        expansion = await expandHistory(document, { now, log, shouldContinue: () => true, maxPages: config.fullHistoryPages, timeoutMs: config.viewMoreTimeoutMs });
        log.info(`loaded ${expansion.pages} more page(s) for the download; stopped: ${expansion.stopped}`);
      }

      stage = "read transactions";
      const { page, warnings } = readPage(now, expansion);
      if (page.records.length === 0) {
        raise("warning", { stage: "find transactions to download", message: "the page shows no transactions it could read", details: page.stats },
          `Nothing to download · ${DETAILS_HINT}`);
        return;
      }

      stage = "prepare the download";
      const file = exportFile(page.records, { prefix: config.exportPrefix });
      saveFile(window, file.filename, file.text);
      session.downloads++;
      session.lastDownload = { filename: file.filename, count: file.count, at: now.toISOString() };
      log.info(`downloaded ${file.filename}: ${file.count} transaction(s), ${file.text.length} chars`);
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

  /** Scrapes the list as it stands and logs what was found, never the transactions' contents. */
  function readPage(now, expansion) {
    const page = scrapePage(document, now, { inlineFresh: reads === 0 });
    reads++;
    log.info("page read", { ...page.stats, coverage: page.coverage });
    for (const note of page.notes) log.debug(`inline snapshot is older than the list: ${note}`);
    for (const record of page.records) {
      log.debug(`row ${record.id} ${record.date} ${record.status}${record.transacted_at ? " +inline" : ""}${record.category_id ? ` ${record.category_id}` : ""}`);
    }
    const warnings = [...page.warnings];
    if (expansion.stopped === "timeout") warnings.push(`clicked View more but no rows appeared within ${config.viewMoreTimeoutMs}ms`);
    for (const failure of page.failures) log.warn(`could not read a transaction: ${failure.message}`, failure);
    for (const warning of warnings) log.warn(warning);
    return { page, warnings };
  }

  // An empty list right after load is normal. Still empty after a while, it is a layout change,
  // or an account without transactions, which the report's page fingerprint makes plain.
  function watchEmptyPage() {
    emptySince ??= Date.now();
    const waited = Date.now() - emptySince;
    if (waited < config.emptyPageTimeoutMs) {
      log.debug(`no transaction rows yet; checking again in ${config.emptyPageTimeoutMs - waited}ms`);
      window.clearTimeout(emptyRecheck);
      emptyRecheck = window.setTimeout(() => sync(), config.emptyPageTimeoutMs - waited + 50);
      return;
    }
    const { rows, detailsLinksAnywhere } = pageFingerprint(document);
    raise(
      "warning",
      {
        stage: "find rows",
        message: `no transaction rows found after ${waited}ms`,
        assertion: 'the list has rows matching [data-id="transaction-item"]',
        details: { rows, detailsLinksAnywhere },
      },
      `No transactions found on this page · ${DETAILS_HINT}`,
    );
  }

  // `result` is null when Homefolder isn't connected and the page was only read.
  function reportOutcome(result, page, warnings, now) {
    const changes = result ? [
      result.create && `${result.create} new`,
      result.update && `${result.update} updated`,
      result.remove && `${result.remove} removed`,
      result.finalize && `${result.finalize} made final`,
    ].filter(Boolean) : [];
    const read = `${page.stats.parsed} read`;
    const saved = result ? (changes.length ? changes.join(", ") : "up to date") : "ready to download";

    if (result?.failed.length) {
      raise("error", { stage: "write to Homefolder", message: `${plural(result.failed.length, "write")} failed`, failed: result.failed },
        `${read} · ${result.failed.length} failed to save · ${DETAILS_HINT}`);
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
    log[state === "error" ? "error" : "warn"](`problem during "${problem.stage}": ${problem.message}`, problem);
    show(state, message, `${problem.stage}: ${problem.assertion ?? problem.message}\n${DETAILS_HINT}`);

    // Wallet re-renders often; print each distinct problem once rather than on every sync.
    const key = JSON.stringify([problem.stage, problem.message, problem.assertion]);
    if (key !== printedProblem) {
      printedProblem = key;
      printReport(`[wallet-export] Something went wrong. Copy everything between the dashed lines, or use "Copy diagnostic report" in the userscript menu:\n${buildReport()}`);
    }
  }

  function buildReport() {
    return formatReport({
      environment: {
        ...environment,
        generatedAt: clock().toISOString(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        userAgent: window.navigator.userAgent,
        url: window.location.origin + window.location.pathname,
        folder: config.folder,
        connected: !needsSetup,
      },
      problem,
      // Without the panel's spending totals and card names: the report must stay shareable.
      lastSync: lastSync && { ...lastSync, summary: undefined, statuses: lastSync.summary.statuses, cards: lastSync.summary.cards.length },
      downloads: session.downloads,
      fingerprint: pageFingerprint(document),
      trail: log.trail(),
    });
  }

  async function copyReport() {
    const text = buildReport();
    try {
      if (typeof gm.setClipboard === "function") await gm.setClipboard(text, "text");
      else await window.navigator.clipboard.writeText(text);
      log.info(`diagnostic report copied (${text.length} chars)`);
      // Only the chip says so; the panel keeps describing the sync.
      if (badge.state) badge.show(badge.state.state, "Diagnostic report copied", badge.state.title);
    } catch (error) {
      log.warn(`could not copy the report (${error.message}); printing it instead`);
      printReport(text);
    }
    return text;
  }

  return { start, sync, download, badge, buildReport, copyReport };
}

// Status is included so a pending charge that posts counts as a change.
function signature(items) {
  return items.map(item => `${item.id}:${item.status}`).join(",");
}

// The rows that couldn't be read are `whatHappened`, e.g. "not saved".
function partialReadProblem(page, warnings, whatHappened) {
  return {
    stage: page.failures.length ? "read every row" : "check the page",
    title: page.failures.length ? undefined : "Something on the page looked wrong",
    message: [
      page.failures.length && `${plural(page.failures.length, "row")} couldn't be read and ${page.failures.length === 1 ? "was" : "were"} ${whatHappened}`,
      warnings.length && plural(warnings.length, "warning"),
    ].filter(Boolean).join("; "),
    failures: page.failures,
    warnings,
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
