const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
const MAX_STRING = 400;
const MAX_ENTRY = 2000;

/**
 * Console logging plus an in-memory trail of the most recent entries at every level, whatever
 * the console level. The trail goes into the diagnostic report, so entries name ids, dates,
 * counts and shapes, never merchants or amounts.
 *
 * Entries are `log.info(message, details?)`. `withTag` returns a logger with another tag
 * writing to the same trail; `withTag(null)` adds no tag, for callers that bring their own.
 */
export function createLogger({ tag, level = "info", sink = console, capacity = 300, clock = () => new Date() }) {
  const threshold = LEVELS[level];
  if (threshold === undefined) throw new Error(`log level is one of ${Object.keys(LEVELS).join(", ")}`);
  const trail = [];

  function make(prefix) {
    const method = name => (message, details) => {
      const text = prefix ? `[${prefix}] ${message}` : String(message);
      trail.push(`${clock().toISOString().slice(11, 23)} ${name.padEnd(5)} ${text}${details === undefined ? "" : ` ${serialize(details)}`}`.slice(0, MAX_ENTRY));
      if (trail.length > capacity) trail.shift();
      if (LEVELS[name] >= threshold) {
        if (details === undefined) sink[name](text);
        else sink[name](text, details);
      }
    };

    return {
      debug: method("debug"),
      info: method("info"),
      warn: method("warn"),
      error: method("error"),
      withTag: other => make(other),
      trail: () => [...trail],
    };
  }

  return make(tag);
}

/** Compact JSON for the trail: errors become their fields, long strings are cut. */
export function serialize(value) {
  try {
    return JSON.stringify(value, (_key, inner) => {
      if (isError(inner)) return errorFields(inner);
      if (typeof inner === "bigint") return String(inner);
      if (typeof inner === "string" && inner.length > MAX_STRING) return `${inner.slice(0, MAX_STRING)}…(${inner.length} chars)`;
      if (typeof inner === "function") return `[function ${inner.name || "anonymous"}]`;
      if (inner && typeof inner === "object" && typeof inner.nodeType === "number") return `[${inner.nodeName}]`;
      return inner;
    });
  } catch (error) {
    return `[unserializable: ${error.message}]`;
  }
}

// Works across realms (the page, the userscript sandbox, jsdom), where instanceof doesn't.
export function isError(value) {
  return Object.prototype.toString.call(value) === "[object Error]";
}

export function errorFields(error) {
  const fields = { name: error.name, message: error.message };
  for (const key of ["assertion", "stage", "details", "action", "current_revision"]) {
    if (error[key] !== undefined) fields[key] = error[key];
  }
  return fields;
}
