// How numbers and times are written. The same as in the proxy's own web UI.

/** Such as "1.3 GB". The space in it does not break. */
export function bytes(count: number): string {
  const units = ["B", "kB", "MB", "GB", "TB"];
  let unit = 0;
  while (count >= 999.5 && unit < units.length - 1) {
    count /= 1000;
    unit += 1;
  }
  const number = unit && count < 9.95 ? count.toFixed(1).replace(".0", "") : Math.round(count);
  return `${number}\u00a0${units[unit]}`;
}

export const rate = (count: number) => `${bytes(count)}/s`;

export function duration(seconds: number): string {
  seconds = Math.max(0, Math.round(seconds));
  if (seconds < 1) return "under 1 s";
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${minutes % 60} min`;
  return `${Math.floor(hours / 24)} days`;
}

/** The time of day, with the date in front if that was not today. Both are in seconds. */
export function clock(time: number, now: number): string {
  const date = new Date(time * 1000);
  return date.toDateString() === new Date(now * 1000).toDateString()
    ? date.toLocaleTimeString()
    : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

export const withoutPort = (address: string) =>
  address.replace(/:\d+$/, "").replace(/^\[|\]$/g, "");

/** Stands for the user where a program used the proxy without logging in. */
export const NO_LOGIN = "No login";
