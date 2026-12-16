import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import Ajv from "ajv/dist/2020.js";
import { scrapePage } from "../src/page.js";
import { assertValidRecord } from "../src/record.js";
import { NOW, walletDom } from "./helpers/wallet-page.js";

const schema = JSON.parse(await readFile(new URL("../schema/transaction.schema.json", import.meta.url), "utf8"));
const validate = new Ajv({ strict: true, allowMatchingProperties: true }).addFormat("date-time", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/).compile(schema);

describe("schema/transaction.schema.json", () => {
  it("accepts every record the script writes", () => {
    for (const options of [{}, { inline: [] }]) {
      for (const record of scrapePage(walletDom(options).window.document, NOW).records) {
        assert.ok(validate(record), `${record.id}: ${JSON.stringify(validate.errors)}`);
      }
    }
  });

  it("agrees with the validator that runs before every write", () => {
    const good = scrapePage(walletDom().window.document, NOW).records[0];
    const variants = [
      good,
      { ...good, date: "12/15/2026" },
      { ...good, amount: "1" },
      { ...good, direction: "out" },
      { ...good, card_ending: "42" },
      { ...good, url: "https://example.com/x" },
      { ...good, transacted_at: "2026-12-15 15:30" },
      Object.fromEntries(Object.entries(good).filter(([key]) => key !== "merchant")),
    ];
    for (const record of variants) {
      const schemaSays = validate(record);
      let validatorSays = true;
      try {
        assertValidRecord(record);
      } catch {
        validatorSays = false;
      }
      assert.equal(validatorSays, schemaSays, JSON.stringify(record));
    }
  });
});
