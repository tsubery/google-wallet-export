import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays, daysBetween, localIsoDate, parseDisplayDate } from "../src/dates.js";

const NOW = new Date(2026, 11, 16, 12);

describe("parseDisplayDate", () => {
  it("reads month and day in the current year", () => {
    assert.equal(parseDisplayDate("Dec 15", NOW), "2026-12-15");
    assert.equal(parseDisplayDate("Jan 2", NOW), "2026-01-02");
    assert.equal(parseDisplayDate("Sept 3", NOW), "2026-09-03");
  });

  it("places days after tomorrow in last year", () => {
    const newYear = new Date(2027, 0, 3, 9);
    assert.equal(parseDisplayDate("Dec 30", newYear), "2026-12-30");
    assert.equal(parseDisplayDate("Jan 3", newYear), "2027-01-03");
    assert.equal(parseDisplayDate("Jan 4", newYear), "2027-01-04");
    assert.equal(parseDisplayDate("Jan 5", newYear), "2026-01-05");
  });

  it("uses an explicit year", () => {
    assert.equal(parseDisplayDate("Dec 20, 2024", NOW), "2024-12-20");
  });

  it("reads relative labels", () => {
    assert.equal(parseDisplayDate("Today", NOW), "2026-12-16");
    assert.equal(parseDisplayDate("yesterday", new Date(2026, 2, 1, 8)), "2026-02-28");
  });

  it("rejects labels it can't place", () => {
    assert.throws(() => parseDisplayDate("15 Dec", NOW), /date looks like/);
    assert.throws(() => parseDisplayDate("Foo 15", NOW), /names a month/);
    assert.throws(() => parseDisplayDate("Feb 30", NOW), /exists in the calendar/);
  });
});

describe("date arithmetic", () => {
  it("adds days across months and leap days", () => {
    assert.equal(addDays("2028-02-28", 1), "2028-02-29");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  });

  it("counts whole days regardless of daylight saving", () => {
    assert.equal(daysBetween("2026-03-01", "2026-03-31"), 30);
    assert.equal(daysBetween("2026-12-16", "2026-12-09"), -7);
  });

  it("formats the local calendar day", () => {
    assert.equal(localIsoDate(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  });
});
