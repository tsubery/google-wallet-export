// Bundles src/ into the installable userscript. `--check` fails if the committed copy is stale.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
export const OUTPUT = `${root}dist/google-wallet-export.user.js`;
const REPOSITORY = "https://github.com/tsubery/google-wallet-export";

function header(version) {
  return `// ==UserScript==
// @name         Google Wallet export
// @namespace    ${REPOSITORY}
// @version      ${version}
// @description  Exports the card transactions Google Wallet shows (via Plaid) as JSON downloads, or syncs them to your Homefolder.
// @author       Gal Tsubery
// @license      MIT
// @homepageURL  ${REPOSITORY}
// @supportURL   ${REPOSITORY}/issues
// @downloadURL  ${REPOSITORY}/raw/main/dist/google-wallet-export.user.js
// @updateURL    ${REPOSITORY}/raw/main/dist/google-wallet-export.user.js
// @match        https://wallet.google.com/*
// @match        https://homefolder.ai/connect/google-wallet*
// @require      https://homefolder.ai/js/homefolder-v1.js
// @connect      homefolder.ai
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.openInTab
// @grant        GM.registerMenuCommand
// @grant        GM.setClipboard
// @run-at       document-idle
// @noframes
// ==/UserScript==
`;
}

export async function buildUserscript() {
  const { version } = JSON.parse(await readFile(`${root}package.json`, "utf8"));
  const result = await build({
    entryPoints: [`${root}src/main.js`],
    bundle: true,
    format: "iife",
    target: "es2022",
    charset: "utf8",
    legalComments: "none",
    write: false,
  });
  return `${header(version)}\n${result.outputFiles[0].text}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const script = await buildUserscript();
  if (process.argv.includes("--check")) {
    const committed = await readFile(OUTPUT, "utf8").catch(() => "");
    if (committed !== script) {
      console.error("dist/ is out of date: run `npm run build` and commit the result.");
      process.exit(1);
    }
    console.log("dist/ is up to date.");
  } else {
    await writeFile(OUTPUT, script);
    console.log(`wrote ${OUTPUT}`);
  }
}
