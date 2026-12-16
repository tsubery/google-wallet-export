import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";

export default defineConfig([
  globalIgnores(["dist/", "coverage/"]),
  js.configs.recommended,
  {
    files: ["src/**/*.js"],
    languageOptions: { globals: globals.browser },
    rules: {
      // Wallet enforces Trusted Types: HTML-string sinks throw there, though jsdom accepts them.
      "no-restricted-properties": [
        "error",
        { property: "innerHTML", message: "Trusted Types pages reject HTML strings; build nodes instead." },
        { property: "outerHTML", message: "Trusted Types pages reject HTML strings; build nodes instead." },
        { property: "insertAdjacentHTML", message: "Trusted Types pages reject HTML strings; build nodes instead." },
        { property: "createContextualFragment", message: "Trusted Types pages reject HTML strings; build nodes instead." },
        { object: "document", property: "write", message: "Trusted Types pages reject HTML strings; build nodes instead." },
      ],
    },
  },
  {
    files: ["scripts/**/*.js", "test/**/*.js", "eslint.config.js"],
    languageOptions: { globals: globals.node },
  },
]);
