// Stores have no time zone of their own yet, so the app uses Dubai time everywhere.
// Dubai is UTC+4 all year (no daylight saving), which keeps the arithmetic fixed.
export const APP_TIME_ZONE = "Asia/Dubai";
const OFFSET_MS = 4 * 60 * 60 * 1000;

/** Calendar date (YYYY-MM-DD) of an instant in Dubai. */
export function appDayKey(date: Date) {
  return new Date(date.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** The instant a Dubai calendar date (YYYY-MM-DD) begins. */
export function appDayStart(dayKey: string) {
  return new Date(`${dayKey}T00:00:00+04:00`);
}

export function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

/** Start (inclusive) and end (exclusive) of the Dubai day, week, month or year holding `now`. */
export function appPeriodRange(period: "day" | "week" | "month" | "year", now = new Date()) {
  const today = appDayKey(now);

  if (period === "day") {
    const start = appDayStart(today);
    return { start, end: addDays(start, 1) };
  }

  if (period === "week") {
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const start = addDays(appDayStart(today), -((weekday + 6) % 7));
    return { start, end: addDays(start, 7) };
  }

  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));

  if (period === "month") {
    const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
    return { start: appDayStart(`${today.slice(0, 7)}-01`), end: appDayStart(`${next}-01`) };
  }

  return { start: appDayStart(`${year}-01-01`), end: appDayStart(`${year + 1}-01-01`) };
}
