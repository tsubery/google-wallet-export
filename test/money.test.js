import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { amountFromUnitsAndNanos, currencyForSymbol, parseDisplayAmount } from "../src/money.js";

describe("parseDisplayAmount", () => {
  it("reads amounts as Wallet displays them", () => {
    assert.deepEqual(parseDisplayAmount("$3.95"), { amount: "3.95", symbol: "$", sign: "" });
    assert.deepEqual(parseDisplayAmount("$2,050.00"), { amount: "2050.00", symbol: "$", sign: "" });
    assert.deepEqual(parseDisplayAmount("$1,234,567.8"), { amount: "1234567.80", symbol: "$", sign: "" });
    assert.deepEqual(parseDisplayAmount(" $7 "), { amount: "7.00", symbol: "$", sign: "" });
  });

  it("keeps an explicit sign", () => {
    assert.equal(parseDisplayAmount("+$5.00").sign, "+");
    assert.equal(parseDisplayAmount("-$5.00").sign, "-");
    assert.equal(parseDisplayAmount("\u2212$5.00").sign, "-");
  });

  it("rejects text that isn't an amount", () => {
    for (const text of ["", "$", "Pending", "$1,23.00", "$3.955", "3.95 USD"]) {
      assert.throws(() => parseDisplayAmount(text), /amount looks like/, text);
    }
  });
});

describe("amountFromUnitsAndNanos", () => {
  it("converts Google's money message exactly", () => {
    assert.equal(amountFromUnitsAndNanos(3, 950_000_000), "3.95");
    assert.equal(amountFromUnitsAndNanos(2050), "2050.00");
    assert.equal(amountFromUnitsAndNanos("27", 490_000_000), "27.49");
    assert.equal(amountFromUnitsAndNanos(0, 10_000_000), "0.01");
    assert.equal(amountFromUnitsAndNanos(1, 5_000), "1.000005");
  });

  it("rejects negative or malformed parts", () => {
    assert.throws(() => amountFromUnitsAndNanos(-1), /units/);
    assert.throws(() => amountFromUnitsAndNanos(1.5), /units/);
    assert.throws(() => amountFromUnitsAndNanos(1, 1e9), /nanos/);
    assert.throws(() => amountFromUnitsAndNanos(1, -1), /nanos/);
  });

  it("agrees with the display form", () => {
    assert.equal(amountFromUnitsAndNanos(2050), parseDisplayAmount("$2,050.00").amount);
    assert.equal(amountFromUnitsAndNanos(4, 500_000_000), parseDisplayAmount("$4.50").amount);
  });
});

describe("currencyForSymbol", () => {
  it("maps common symbols and nothing else", () => {
    assert.equal(currencyForSymbol("$"), "USD");
    assert.equal(currencyForSymbol("€"), "EUR");
    assert.equal(currencyForSymbol("CHF"), null);
  });
});
