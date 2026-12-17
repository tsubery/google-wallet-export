import { createLogger } from "../../src/log.js";

// An in-memory stand-in for the homefolder-v1.js client: the same method names, result shapes
// and error codes, for one folder.
export class HomefolderError extends Error {
  constructor(code) {
    super(code);
    this.name = "HomefolderError";
  }
}

export class FakeHomefolder {
  constructor(folder, files = {}) {
    this.folder = folder;
    this.files = new Map();
    this.calls = [];
    this.revisions = 0;
    // Called before each write; a test can change a file here to simulate another writer.
    this.beforeWrite = null;
    for (const [filename, { content, final = false }] of Object.entries(files)) this.put(filename, content, final);
  }

  put(filename, content, final = false) {
    this.files.set(filename, { content: structuredClone(content), final, revision: `r${++this.revisions}` });
  }

  content(filename) {
    return this.files.get(filename)?.content;
  }

  async list_documents({ folder, include_metadata }) {
    this.record("list_documents", { folder });
    this.checkFolder(folder);
    const items = [...this.files].sort(([a], [b]) => a.localeCompare(b)).map(([filename, file]) =>
      include_metadata ? { filename, revision: file.revision, size: JSON.stringify(file.content).length, media_type: "application/json", final: file.final } : filename,
    );
    return { items, next_cursor: null };
  }

  async read_document({ folder, filename }) {
    this.record("read_document", { folder, filename });
    const file = this.existing(folder, filename);
    // Homefolder stores canonical JSON, so keys come back sorted.
    return { filename, content: sortKeys(file.content), revision: file.revision, final: file.final };
  }

  async create_document({ folder, filename, content, final = false, exact_name, source_id }) {
    this.record("create_document", { folder, filename, final, exact_name, source_id });
    this.checkFolder(folder);
    await this.beforeWrite?.("create_document", filename);
    const file = this.files.get(filename);
    if (file) {
      if (JSON.stringify(sortKeys(file.content)) !== JSON.stringify(sortKeys(content))) throw new HomefolderError("name_conflict");
      return { status: "duplicate", filename };
    }
    this.put(filename, content, final);
    return { status: "created", filename, revision: this.files.get(filename).revision };
  }

  async replace_document({ folder, filename, expected_revision, content, final = false }) {
    this.record("replace_document", { folder, filename, expected_revision, final });
    await this.beforeWrite?.("replace_document", filename);
    const file = this.existing(folder, filename);
    if (file.final) throw new HomefolderError("final");
    if (file.revision !== expected_revision) throw new HomefolderError("revision_conflict");
    this.put(filename, content, final);
    return { status: "updated", filename, revision: this.files.get(filename).revision };
  }

  async finalize_document({ folder, filename, expected_revision }) {
    this.record("finalize_document", { folder, filename, expected_revision });
    await this.beforeWrite?.("finalize_document", filename);
    const file = this.existing(folder, filename);
    if (file.revision !== expected_revision) throw new HomefolderError("revision_conflict");
    file.final = true;
    return { status: "finalized", filename, revision: file.revision };
  }

  writes() {
    return this.calls.filter(call => !["list_documents", "read_document"].includes(call.tool));
  }

  record(tool, args) {
    this.calls.push({ tool, ...args });
  }

  checkFolder(folder) {
    if (folder !== this.folder) throw new HomefolderError("forbidden");
  }

  existing(folder, filename) {
    this.checkFolder(folder);
    const file = this.files.get(filename);
    if (!file) throw new HomefolderError("not_found");
    return file;
  }
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])]));
  }
  return value;
}

// A real logger that prints nothing but keeps its trail, as the app's report needs.
export const quietLog = () => createLogger({ tag: "test", level: "silent" });
export const silentLog = quietLog();
