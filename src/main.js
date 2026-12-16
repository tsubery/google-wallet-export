/* global Homefolder, GM */
import { createApp } from "./app.js";
import { CONFIG, PERMISSIONS, SETUP_URL } from "./config.js";
import { describeProblem, formatReport, pageFingerprint } from "./diagnostics.js";
import { createLogger } from "./log.js";

const log = createLogger({ tag: "wallet-export", level: CONFIG.logLevel });

(async () => {
  const environment = {
    script: `${GM.info?.script?.name ?? "google-wallet-export"} ${GM.info?.script?.version ?? "unknown version"}`,
    manager: `${GM.info?.scriptHandler ?? "unknown manager"} ${GM.info?.version ?? ""}`.trim(),
    homefolderClient: typeof Homefolder === "object" ? `${Homefolder.version ?? "?"} (protocol ${Homefolder.protocol_version ?? "?"})` : "missing",
  };

  let hf = null;
  try {
    // On the setup page this wires up the pairing button and returns null.
    hf = await Homefolder.connectInstalled(CONFIG.homefolderOrigin, CONFIG.scriptId, {
      scriptName: CONFIG.scriptName,
      permissions: PERMISSIONS,
      log_level: "debug",
      // The client tags its own entries "[homefolder]" and logs names and sizes, never content.
      logger: log.withTag(null),
    });
  } catch (error) {
    log.error("could not connect to Homefolder", error);
  }

  if (window.location.hostname !== "wallet.google.com") return;
  try {
    await createApp({ hf, window, gm: GM, config: CONFIG, setupUrl: SETUP_URL, log, environment }).start();
  } catch (error) {
    // The app reports its own problems; this is for a failure before it could.
    log.error("the script failed to start", error);
    console.error(`[wallet-export] The script failed to start. Copy everything between the dashed lines:\n${formatReport({
      environment: { ...environment, url: window.location.origin + window.location.pathname, userAgent: navigator.userAgent },
      problem: describeProblem("start", error),
      fingerprint: safely(() => pageFingerprint(document)),
      trail: log.trail(),
    })}`);
  }
})();

function safely(fn) {
  try {
    return fn();
  } catch (error) {
    return { unavailable: error.message };
  }
}
