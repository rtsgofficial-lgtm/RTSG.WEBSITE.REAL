import { describe, expect, it } from "vitest";
import { formatNewsClock, newsClockIndex, NEWS_CLOCK_CITIES } from "../shared/newsClock";

describe("News world clock", () => {
  it("rotates in the requested order at seven-second boundaries and loops", () => {
    expect(NEWS_CLOCK_CITIES.map(city => city.name)).toEqual([
      "Moscow", "Beijing", "Pyongyang", "Istanbul", "Denver",
    ]);
    expect([0, 6999, 7000, 14000, 21000, 28000, 35000, 42000].map(newsClockIndex))
      .toEqual([0, 0, 1, 2, 3, 4, 0, 1]);
  });

  it("formats each city's local time and handles a different local date", () => {
    const instant = new Date("2026-01-01T00:05:06Z");
    expect(NEWS_CLOCK_CITIES.map((_, index) => formatNewsClock(index, instant).time))
      .toEqual(["03:05:06", "08:05:06", "09:05:06", "03:05:06", "17:05:06"]);
    expect(formatNewsClock(0, instant).date).toBe("Thu, Jan 1, 2026");
    expect(formatNewsClock(4, instant).date).toBe("Wed, Dec 31, 2025");
  });

  it("uses Denver's daylight-saving rules", () => {
    const summer = new Date("2026-07-01T12:00:00Z");
    const winter = new Date("2026-01-01T12:00:00Z");
    expect(formatNewsClock(4, summer).time).toBe("06:00:00");
    expect(formatNewsClock(4, winter).time).toBe("05:00:00");
  });
});
