// Use IANA time zones so the clocks follow each city's local calendar and
// time-zone rules (including daylight saving) without hard-coded UTC offsets.
export const NEWS_CLOCK_CITIES = [
  { name: "Moscow", timeZone: "Europe/Moscow" },
  { name: "Beijing", timeZone: "Asia/Shanghai" },
  { name: "Pyongyang", timeZone: "Asia/Pyongyang" },
  { name: "Istanbul", timeZone: "Europe/Istanbul" },
  { name: "Denver", timeZone: "America/Denver" },
] as const;

export const NEWS_CLOCK_INTERVAL_MS = 7_000;

export type NewsClockCity = (typeof NEWS_CLOCK_CITIES)[number];

const formatters = NEWS_CLOCK_CITIES.map(city => ({
  date: new Intl.DateTimeFormat("en-US", {
    timeZone: city.timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }),
  time: new Intl.DateTimeFormat("en-GB", {
    timeZone: city.timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }),
}));

export function newsClockIndex(elapsedMs: number): number {
  return Math.floor(Math.max(0, elapsedMs) / NEWS_CLOCK_INTERVAL_MS) %
    NEWS_CLOCK_CITIES.length;
}

export function formatNewsClock(cityIndex: number, instant: Date | number) {
  const city = NEWS_CLOCK_CITIES[cityIndex];
  const formatter = formatters[cityIndex];
  return {
    city: city.name,
    date: formatter.date.format(instant),
    time: formatter.time.format(instant),
  };
}
