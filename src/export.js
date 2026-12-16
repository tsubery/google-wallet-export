import { assert } from "./assert.js";
import { assertValidRecord, canonicalRecord } from "./record.js";

/**
 * The transactions as one JSON file: a list of records, oldest first, each the same document
 * the Homefolder sync writes. Named `<prefix>.<from>_<to>.json` after the days it covers, the
 * way the other exporters name a file that spans a range.
 */
export function exportFile(records, { prefix }) {
  assert(records.length > 0, "there are transactions to export", { records: records.length });
  for (const record of records) assertValidRecord(record);

  const sorted = [...records].sort((a, b) =>
    a.date.localeCompare(b.date) || (a.transacted_at ?? "").localeCompare(b.transacted_at ?? "") || a.id.localeCompare(b.id));
  const from = sorted[0].date;
  const to = sorted.at(-1).date;
  return {
    filename: `${prefix}.${from === to ? from : `${from}_${to}`}.json`,
    text: `${JSON.stringify(sorted.map(canonicalRecord), null, 2)}\n`,
    count: sorted.length,
    from,
    to,
  };
}

/**
 * Hands the text to the browser as a download. The link is attached while it is clicked
 * because Firefox ignores clicks on detached links; the object URL outlives the click because
 * the browser reads it asynchronously.
 */
export function saveFile(window, filename, text) {
  const url = window.URL.createObjectURL(new window.Blob([text], { type: "application/json" }));
  const link = window.document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  window.document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
  }
}
