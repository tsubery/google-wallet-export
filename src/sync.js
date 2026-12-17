import { assert } from "./assert.js";
import { indexDocuments, planSync, summarize } from "./plan.js";
import { assertValidRecord } from "./record.js";

// Another writer changed the document since it was read, or made it final.
const LOST_RACE = new Set(["revision_conflict", "final"]);
const CREATE_STATUSES = new Set(["created", "duplicate", "accepted"]);

/**
 * The folder's records by transaction id. Provisional ones are read, since planning needs their
 * content; final ones never change, so the listing is enough.
 */
export async function readFolder(hf, folder, log) {
  const started = Date.now();
  const listing = await hf.list_documents({ folder, include_metadata: true });
  assert(Array.isArray(listing?.items), "list_documents returns items", { folder, shape: typeof listing?.items });
  for (const item of listing.items) {
    assert(item && typeof item.filename === "string" && typeof item.final === "boolean",
      "each listed document has a filename and a final flag", { folder, keys: item && Object.keys(item) });
  }

  const { byId, ignored } = indexDocuments(listing.items);
  if (ignored.length) log.info(`leaving ${ignored.length} file(s) not named <date>.<id>.json alone`, ignored.slice(0, 20));

  const provisional = [...byId.values()].filter(doc => !doc.final);
  for (const doc of provisional) Object.assign(doc, await readDocument(hf, folder, doc.filename));

  log.info(`folder ${folder}: ${byId.size} record(s), ${byId.size - provisional.length} final, ${provisional.length} provisional read in ${Date.now() - started}ms`);
  log.debug("provisional records", provisional.map(doc => `${doc.filename} ${doc.content.status}`));
  return byId;
}

async function readDocument(hf, folder, filename) {
  const result = await hf.read_document({ folder, filename, include_metadata: true });
  const { content, revision, final } = result ?? {};
  assert(content && typeof content === "object" && !Array.isArray(content), "a record is a JSON object", {
    filename, type: Array.isArray(content) ? "array" : typeof content,
  });
  assert(typeof revision === "string", "read_document returns a revision", { filename, keys: Object.keys(result ?? {}) });
  return { content, revision, final: final === true };
}

/**
 * Plans against `existing` and writes the result. A write that loses a race with another writer
 * is planned again from a fresh read, once. Other failures, including a record that fails
 * validation, are collected so one bad document doesn't stop the rest.
 */
export async function writeRecords({ hf, folder, records, existing, coverage, today, finalizeAfterDays, log }) {
  const plan = options => planSync({ coverage, today, finalizeAfterDays, ...options });
  const actions = plan({ records, existing });
  log.info("plan", summarize(actions));
  for (const action of actions.filter(a => a.type !== "unchanged")) {
    log.debug(`planned ${action.type} ${action.filename}${action.final ? " (final)" : ""}`, action.content && { status: action.content.status });
  }

  const done = [];
  const failed = [];
  const fail = (action, error, attempt) => {
    failed.push({ id: action.id, filename: action.filename, type: action.type, error: error.message, assertion: error.assertion, details: error.details });
    log.warn(`${action.type} ${action.filename} failed${attempt}: ${error.message}`, error);
  };

  for (const action of actions) {
    try {
      done.push(await execute(hf, folder, action, log));
    } catch (error) {
      if (!LOST_RACE.has(error.message)) {
        fail(action, error, "");
        continue;
      }

      log.info(`${action.filename} changed while syncing (${error.message}); reading it again`);
      try {
        const doc = { ...existing.get(action.id), ...(await readDocument(hf, folder, action.filename)) };
        const [retry] = plan({ records: records.filter(r => r.id === action.id), existing: new Map([[action.id, doc]]) });
        // No action means the other writer already made the record final.
        if (retry) done.push(await execute(hf, folder, retry, log));
      } catch (retryError) {
        fail(action, retryError, " on retry");
      }
    }
  }

  const madeFinal = done.filter(action => action.type === "finalize" || action.final).length;
  return { ...summarize(done), madeFinal, failed };
}

async function execute(hf, folder, action, log) {
  if (action.type === "unchanged") return action;
  if (action.content) assertValidRecord(action.content);

  const started = Date.now();
  const final = action.final ? { final: true } : {};
  let result;
  switch (action.type) {
    case "create":
      result = await hf.create_document({
        folder, filename: action.filename, content: action.content, exact_name: true, source_id: action.id, ...final,
      });
      assert(CREATE_STATUSES.has(result?.status), "create_document reports created, duplicate or accepted", {
        filename: action.filename, status: result?.status,
      });
      if (result.status === "duplicate") log.warn(`${action.filename} was already stored with this content, though the listing didn't show it`);
      break;
    case "update":
    case "remove":
      result = await hf.replace_document({
        folder, filename: action.filename, expected_revision: action.revision, content: action.content, ...final,
      });
      break;
    case "finalize":
      result = await hf.finalize_document({ folder, filename: action.filename, expected_revision: action.revision });
      break;
    default:
      assert(false, "action type is known", { type: action.type });
  }

  assert(result && typeof result === "object", `${action.type} returns a result object`, { filename: action.filename, type: typeof result });
  log.debug(`${action.type} ${action.filename}${action.final ? " (final)" : ""}: ${result.status ?? "ok"} in ${Date.now() - started}ms`);
  return action;
}
