import { assert } from "./assert.js";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_DAY = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2})(?:, (\d{4}))?$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** The calendar day of `date` in the browser's time zone, as YYYY-MM-DD. */
export function localIsoDate(date) {
  return formatIsoDate(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(isoDate, days) {
  return new Date(utcMidnight(isoDate) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(fromIsoDate, toIsoDate) {
  return Math.round((utcMidnight(toIsoDate) - utcMidnight(fromIsoDate)) / DAY_MS);
}

/**
 * Wallet's list labels: "Today", "Yesterday", "Dec 15", or "Dec 15, 2025" for older years.
 * `now` anchors the relative labels and the year Wallet leaves out.
 */
export function parseDisplayDate(label, now) {
  const text = String(label).trim();
  const today = localIsoDate(now);
  if (/^today$/i.test(text)) return today;
  if (/^yesterday$/i.test(text)) return addDays(today, -1);

  const match = MONTH_DAY.exec(text);
  assert(match, "date looks like Dec 15 or Dec 15, 2025", { label: text });
  const month = MONTHS.indexOf(match[1].toLowerCase());
  assert(month >= 0, "date names a month", { label: text });
  const day = Number(match[2]);

  let year = match[3] ? Number(match[3]) : now.getFullYear();
  // Without a year, a day after tomorrow can only be last year's. Tomorrow itself is allowed:
  // Wallet may date transactions in a time zone ahead of the browser's.
  if (!match[3] && formatIsoDate(year, month, day) > addDays(today, 1)) year -= 1;

  const iso = formatIsoDate(year, month, day);
  assert(new Date(utcMidnight(iso)).getUTCDate() === day, "date exists in the calendar", { label: text });
  return iso;
}

function formatIsoDate(year, monthIndex, day) {
  return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function utcMidnight(isoDate) {
  const match = ISO_DATE.exec(isoDate);
  assert(match, "date is YYYY-MM-DD", { isoDate });
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}
