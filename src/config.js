export const CONFIG = Object.freeze({
  // To use a self-hosted Homefolder, change this together with @require and @connect in the
  // userscript header (scripts/build.js).
  homefolderOrigin: "https://homefolder.ai",
  // The setup link is <homefolderOrigin>/connect/<scriptId>.
  scriptId: "google-wallet",
  scriptName: "Google Wallet export",
  folder: "finance/expenses/google-wallet",
  // Posted transactions this many days old are written final. Until then, Wallet may still
  // revise them, e.g. when the bank cleans up the merchant name.
  finalizeAfterDays: 7,
  // Downloads are named <exportPrefix>.<from>_<to>.json.
  exportPrefix: "google-wallet",
  // When the page doesn't reach back to the newest stored transaction, "View more" is clicked
  // up to this many times (20 transactions each) on an ordinary sync.
  autoExpandPages: 5,
  // The cap for "Sync full history" and "Download full history".
  fullHistoryPages: 200,
  // Wallet re-renders in bursts; changes are synced once the page has been still this long.
  debounceMs: 1500,
  viewMoreTimeoutMs: 15_000,
  // A transactions page still without rows after this long is reported as a probable layout change.
  emptyPageTimeoutMs: 20_000,
  // What reaches the console. Chrome shows "debug" only with the Verbose level selected. The
  // diagnostic report's log keeps every level regardless.
  logLevel: "debug",
});

export const PERMISSIONS = Object.freeze([
  { folder: CONFIG.folder, scope: "exact", operations: ["list", "read", "create", "modify"] },
]);

export const SETUP_URL = `${CONFIG.homefolderOrigin}/connect/${CONFIG.scriptId}`;
