import { formatDay, formatMoney } from "./stats.js";

const MAX_PROBLEM_LINES = 4;

/**
 * What the status panel shows, as plain data: sections of labelled figures, notes, the current
 * problem and the available actions. The badge only renders it.
 *
 * `lastSync` is the app's record of the latest completed read of the page, with `result` null
 * when Homefolder isn't connected; `session` counts this page visit; `busy` names what is
 * running, e.g. "Syncing", or is null.
 */
export function statusView({ headline, needsSetup, busy, lastSync, problem, session, folder, now, locale }) {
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
        { label: "with full details", value: stats.enriched, hint: "Exact time, bank description and address, from a full page load" },
      ],
      notes: [
        summary.from && `${formatDay(summary.from, thisYear, locale)} – ${formatDay(summary.to, thisYear, locale)}`,
        statusBreakdown(summary.statuses),
        stats.duplicates ? `${stats.duplicates} listed twice` : null,
        expansion.pages ? `Loaded ${expansion.pages} more page${expansion.pages === 1 ? "" : "s"} of history` : null,
      ].filter(Boolean),
    });

    if (result) sections.push({
      title: "Saved to Homefolder",
      tiles: [
        { label: "new", value: result.create, tone: result.create ? "good" : null },
        { label: "updated", value: result.update },
        { label: "removed", value: result.remove, hint: "Pending charges that disappeared from Wallet" },
        { label: "made final", value: result.madeFinal, hint: "Posted at least a week ago; Homefolder won't let them change" },
        { label: "unchanged", value: result.unchanged },
        { label: "failed", value: result.failed.length, tone: result.failed.length ? "bad" : null },
      ],
      notes: [`${folder} holds ${folderTotals.total} transaction${folderTotals.total === 1 ? "" : "s"}, ${folderTotals.final} final`],
    });

    if (summary.totals.length) {
      sections.push({
        title: "Spending shown",
        tiles: summary.totals.flatMap(total => [
          { label: suffix("spent", total.currency, summary), value: formatMoney(total.spent, total.currency, locale) },
          { label: suffix("pending", total.currency, summary), value: formatMoney(total.pending, total.currency, locale) },
          ...(total.refunds ? [{ label: suffix("refunds", total.currency, summary), value: formatMoney(total.refunds, total.currency, locale) }] : []),
        ]),
        notes: [summary.cards.map(({ card, count }) => `${card} × ${count}`).join(" · ")],
      });
    }
  }

  if (needsSetup) {
    sections.push({
      title: "Homefolder",
      tiles: [],
      notes: ["Not connected. Connect it to sync these transactions automatically, then reload this page once you've approved access."],
    });
  }

  const download = [
    { id: "download", label: "Download JSON", primary: needsSetup && !problem, disabled: !!busy, hint: "The transactions loaded on this page" },
    { id: "fullDownload", label: "Download full history", disabled: !!busy, hint: "Loads every older transaction Wallet has, then downloads them" },
  ];
  return {
    headline,
    sections,
    problem: problem ? problemView(problem) : null,
    footer: footer({ lastSync, session, busy, needsSetup, locale }),
    actions: [
      ...(needsSetup
        ? [...download, { id: "connect", label: "Connect Homefolder" }]
        : [
          { id: "sync", label: busy === "Syncing" ? "Syncing…" : "Sync now", primary: !problem, disabled: !!busy },
          { id: "fullSync", label: "Sync full history", disabled: !!busy },
          download[0],
        ]),
      { id: "copy", label: "Copy diagnostic report", primary: !!problem },
    ],
  };
}

function statusBreakdown(statuses) {
  return Object.entries(statuses)
    .sort(([a], [b]) => (a === "pending" ? -1 : b === "pending" ? 1 : a.localeCompare(b)))
    .map(([status, count]) => `${count} ${status}`)
    .join(" · ");
}

// Only mention the currency when there is more than one.
function suffix(label, currency, summary) {
  return summary.totals.length > 1 ? `${label} (${currency})` : label;
}

function problemView(problem) {
  const lines = [
    ...(problem.failures ?? []).map(f => `Row ${f.index}: ${f.message}`),
    ...(problem.warnings ?? []),
    ...(problem.failed ?? []).map(f => `${f.filename}: ${f.error}`),
  ];
  if (!lines.length) lines.push(problem.assertion ? `Expected: ${problem.assertion}` : problem.message);
  const more = lines.length - MAX_PROBLEM_LINES;
  return {
    title: problem.title ?? `Couldn't ${problem.stage}`,
    summary: problem.message,
    lines: [...lines.slice(0, MAX_PROBLEM_LINES), ...(more > 0 ? [`…and ${more} more in the diagnostic report`] : [])],
  };
}

function footer({ lastSync, session, busy, needsSetup, locale }) {
  const time = iso => new Date(iso).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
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
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}
