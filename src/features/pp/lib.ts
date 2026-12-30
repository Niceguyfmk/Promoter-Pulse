import { APP_TIME_ZONE } from "@/shared/time/app-time";

import type { Sale, Shift } from "./types";

const parts = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: APP_TIME_ZONE });

const time = parts({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const hm = (value: number) => time.format(value);
export const plain = (value: number) => Math.round(value).toLocaleString("en-US");
export const money = (value: number) => `AED ${plain(value)}`;

/** "Thu 24 Dec" from a YYYY-MM-DD date. */
export function dayLabel(date: string) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC"
  })
    .format(new Date(`${date}T00:00:00Z`))
    .replace(",", "");
}

export function monthLabel(date: string) {
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(`${date}T00:00:00Z`));
}

export const longDay = (now: number) =>
  parts({ weekday: "long", day: "numeric", month: "long", year: "numeric" })
    .format(now)
    .replace(",", "");

export function greeting(now: number) {
  const hour = Number(hm(now).slice(0, 2));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

const two = (value: number) => String(value).padStart(2, "0");

export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

export function mmss(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${two(s % 60)}`;
}

export function hours(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 3600)}h ${two(Math.floor(s / 60) % 60)}m`;
}

/** Leaving the store with less than this worked pauses the shift instead of ending it. */
export const FULL_SHIFT_SECONDS = 6 * 3600;

export const onBreak = (shift: Shift) => shift.breaks.some((item) => !item.e);

export const breakSeconds = (shift: Pick<Shift, "breaks">, now: number) =>
  shift.breaks.reduce((total, item) => total + Math.max(0, (item.e ?? now) - item.s), 0) / 1000;

export function workedSeconds(
  shift: Pick<Shift, "breaks" | "checkInAt" | "checkOutAt">,
  now: number
) {
  const end = shift.checkOutAt ?? now;
  return Math.max(0, (end - shift.checkInAt) / 1000 - breakSeconds(shift, end));
}

export const span = (shift: Shift) =>
  `${hm(shift.checkInAt)} to ${shift.checkOutAt ? hm(shift.checkOutAt) : "now"}`;

export const counted = (sales: Sale[]) => sales.filter((sale) => sale.status !== "rejected");

/** Units and value of sales, leaving out rejected ones. */
export const totals = (sales: Sale[]) =>
  counted(sales).reduce(
    (total, sale) => ({
      units: total.units + sale.qty,
      value: total.value + sale.qty * sale.price
    }),
    { units: 0, value: 0 }
  );

export function stats(sales: Sale[]) {
  const result = {
    verifiedUnits: 0,
    pendingUnits: 0,
    rejectedUnits: 0,
    verifiedValue: 0,
    pendingValue: 0,
    accrued: 0,
    pending: 0,
    byProduct: {} as Record<string, { name: string; rate: number; v: number; p: number }>
  };

  for (const sale of sales) {
    if (sale.status === "rejected") {
      result.rejectedUnits += sale.qty;
      continue;
    }

    // The rate is part of the key: a rate change shows as its own line.
    const key = `${sale.name}|${sale.rate}`;
    const row = (result.byProduct[key] ??= { name: sale.name, rate: sale.rate, v: 0, p: 0 });

    if (sale.status === "verified") {
      result.verifiedUnits += sale.qty;
      result.verifiedValue += sale.qty * sale.price;
      result.accrued += sale.qty * sale.rate;
      row.v += sale.qty;
    } else {
      result.pendingUnits += sale.qty;
      result.pendingValue += sale.qty * sale.price;
      result.pending += sale.qty * sale.rate;
      row.p += sale.qty;
    }
  }

  // Drop floating point noise, so a value equal to the target counts as reached.
  result.verifiedValue = Math.round(result.verifiedValue * 100) / 100;
  result.pendingValue = Math.round(result.pendingValue * 100) / 100;

  return result;
}

export function distanceLabel(meters: number) {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}
