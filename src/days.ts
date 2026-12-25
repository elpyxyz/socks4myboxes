import type { Day, State } from "./api";

const DAY = 86400e3; // in milliseconds
export const DAYS = 30; // DAYS_SHOWN in the proxy's database.py

/** The last 30 days up to today, oldest first. The proxy leaves out those without traffic. */
export function lastDays({ now, days }: Pick<State, "now" | "days">): Day[] {
  const known = new Map(days.map((day) => [day.day, day]));
  const today = Math.floor((now * 1000) / DAY) * DAY;
  return Array.from({ length: DAYS }, (_, index) => {
    const day = new Date(today - (DAYS - 1 - index) * DAY).toISOString().slice(0, 10);
    return known.get(day) ?? { day, opened: 0, sent: 0, received: 0 };
  });
}

/** Such as "Dec 24", in the order of the reader's language. */
export const dayName = (day: string, more?: Intl.DateTimeFormatOptions) =>
  new Date(day).toLocaleDateString([], { timeZone: "UTC", day: "numeric", month: "short", ...more });
