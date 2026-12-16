export class AssertionError extends Error {
  constructor(message, details) {
    super(message);
    this.name = "AssertionError";
    this.details = details;
  }
}

export function assert(condition, message, details) {
  if (!condition) throw new AssertionError(message, details);
}
