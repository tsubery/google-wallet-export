import { assert } from "./assert.js";
import { daysBetween } from "./dates.js";
import { canonicalRecord, sameRecord } from "./record.js";

// <date>.<id>.json. The date leads so a folder listing sorts by day, and matches the Homefolder
// filename pattern {date:YYYY-MM-DD}.{id}.json if the owner sets one.
const FILENAME = /^(\d{4}-\d{2}-\d{2})\.([A-Za-z0-9_-]+)\.json$/;

export function recordFilename(record) {
  return `${record.date}.${record.id}.json`;
}

/**
 * Indexes a folder listing (list_documents with include_metadata) by transaction id. Files that
 * aren't named like records are left alone and reported in `ignored`.
 */
export function indexDocuments(entries) {
  const byId = new Map();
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

/** Posted transactions older than `finalizeAfterDays` no longer change and are written final. */
export function isSettled(record, today, finalizeAfterDays) {
  return record.status === "posted" && daysBetween(record.date, today) >= finalizeAfterDays;
}

/**
 * Decides what to write. Pure: the caller supplies the scraped records and the folder's current
 * documents (with `content` for every provisional one) and executes the returned actions.
 *
 *  - A new transaction is created; a known provisional one is updated when anything changed.
 *    Fields the page didn't show this time (the inline-only ones) keep their stored values.
 *  - A provisional record missing from the page while its date falls inside `coverage` is marked
 *    "removed": a pending charge that was dropped, or re-issued under a new id when it posted.
 *    It stays provisional and comes back if Wallet shows it again.
 *  - Once settled, a record is written final, including records the page no longer shows.
 *
 * `coverage.from` is the newest day that might be only partly on the page; every transaction
 * dated after it is shown. Pass null when the page can't vouch for that (a parse failure).
 */
export function planSync({ records, existing, coverage, today, finalizeAfterDays }) {
  const settled = record => isSettled(record, today, finalizeAfterDays);
  const actions = [];
  const listed = new Set();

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

// Bookkeeping: each record and each provisional document gets exactly one action, and no two
// creates share a filename or reuse a stored one.
function checkPlan(actions, records, existing) {
  const perId = new Map();
  for (const action of actions) perId.set(action.id, (perId.get(action.id) ?? 0) + 1);
  const expected = new Set([...records.map(r => r.id), ...[...existing].filter(([, doc]) => !doc.final).map(([id]) => id)]);

  const doubled = [...perId].filter(([, n]) => n > 1).map(([id]) => id);
  const unplanned = [...expected].filter(id => !perId.has(id));
  assert(doubled.length === 0 && unplanned.length === 0, "every record and provisional document has exactly one action", { doubled, unplanned });

  const stored = new Set([...existing.values()].map(doc => doc.filename));
  const created = actions.filter(a => a.type === "create").map(a => a.filename);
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

export function summarize(actions) {
  const summary = { create: 0, update: 0, remove: 0, finalize: 0, unchanged: 0 };
  for (const action of actions) summary[action.type]++;
  return summary;
}
