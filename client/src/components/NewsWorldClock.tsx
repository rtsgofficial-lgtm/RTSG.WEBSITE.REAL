import { useEffect, useState } from "react";
import { Globe2 } from "lucide-react";
import {
  NEWS_CLOCK_CITIES,
  formatNewsClock,
  newsClockIndex,
} from "@shared/newsClock";

export default function NewsWorldClock() {
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);

  useEffect(() => {
    const update = () => setNow(Date.now());
    // Derive the city from elapsed time, so delayed or backgrounded timers
    // catch up on return instead of drifting away from the seven-second cycle.
    const timer = window.setInterval(update, 1_000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  const activeIndex = newsClockIndex(now - startedAt);
  const instant = new Date(now);

  return (
    <div className="news-world-clock" aria-label="World clock" role="group">
      <div className="news-world-clock-inner">
        <Globe2 className="news-world-clock-icon" aria-hidden="true" />
        <div className="news-clock-slides">
          {NEWS_CLOCK_CITIES.map((city, index) => {
            const display = formatNewsClock(index, instant);
            const active = index === activeIndex;
            return (
              <div
                key={city.timeZone}
                className={`news-clock-slide${active ? " is-active" : ""}`}
                aria-hidden={!active}
                data-city={city.name}
              >
                <span className="news-clock-city">{display.city}</span>
                <time className="news-clock-value" dateTime={instant.toISOString()}>
                  <span className="news-clock-date">{display.date}</span>
                  <span className="news-clock-time">{display.time}</span>
                </time>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
