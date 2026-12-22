// Day before month and a 24-hour clock everywhere, as the approved look writes dates.
const LOCALE = "en-GB";

/** "20 Dec" */
export function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString(LOCALE, { day: "numeric", month: "short" });
}

/** "20 Dec 2026" */
export function longDate(iso: string) {
  return new Date(iso).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" });
}

/** "Tue 22 Dec, 23:59" */
export function dayTime(iso: string) {
  return new Date(iso).toLocaleString(LOCALE, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "14:02" */
export function clockTime(iso: string) {
  return new Date(iso).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
}

/** "Sunday 20 December 2026" */
export function fullDate(date: Date) {
  return new Intl.DateTimeFormat(LOCALE, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    .formatToParts(date)
    .filter((part) => part.type !== "literal")
    .map((part) => part.value)
    .join(" ");
}

const DAY = 24 * 3600 * 1000;

/** Whole days until `iso`, rounded up; 0 once it has passed. */
export function daysUntil(iso: string, now = Date.now()) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / DAY));
}

/** "48.2 MB" */
export function fileSize(bytes: number) {
  const units = ["bytes", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return unit === 0 ? `${value} bytes` : `${value.toFixed(1)} ${units[unit]}`;
}

export function hostOf(url: string) {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** "1 application", "3 applications" */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "18 Dec, 14:20" */
export const stamp = (iso: string) => `${shortDate(iso)}, ${clockTime(iso)}`;

/** "Fri 18 Dec" */
export function weekdayDate(iso: string) {
  return new Date(iso).toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short" });
}

/** "9%" from 1 of 11; 0 of 0 is 0%. */
export const percent = (part: number, whole: number) => `${whole ? Math.round((part / whole) * 100) : 0}%`;

/** "14 Dec 2026" from a date with no time ("2026-12-14"), read as that calendar day wherever the user is. */
export const calendarDay = (date: string) => longDate(`${date}T12:00:00`);

/** "14 Mar 2026"; a day the user gave is stored as midnight UTC, so it is read as that calendar day. */
export const appliedDate = (iso: string) =>
  iso.endsWith("T00:00:00.000Z") ? calendarDay(iso.slice(0, 10)) : longDate(iso);
