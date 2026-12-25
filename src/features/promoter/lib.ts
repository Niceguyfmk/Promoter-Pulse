import { APP_TIME_ZONE } from "@/shared/time/app-time";

function formatter(options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: APP_TIME_ZONE });
}

const time = formatter({ hour: "2-digit", minute: "2-digit" });
const day = formatter({ weekday: "short", day: "numeric", month: "short" });
const longDay = formatter({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const hour = formatter({ hour: "numeric", hourCycle: "h23" });

export const formatTime = (value: string | Date) => time.format(new Date(value));
export const formatDay = (value: string | Date) => day.format(new Date(value));
export const formatLongDay = (value: Date) => longDay.format(value);

export function greeting(now: Date) {
  const current = Number(hour.format(now));
  return current < 12 ? "Good morning" : current < 17 ? "Good afternoon" : "Good evening";
}

export function minutesBetween(start: string, end: string | null) {
  if (!end) return 0;
  return Math.max(0, Math.floor((new Date(end).getTime() - new Date(start).getTime()) / 60000));
}

export function formatMinutes(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}
