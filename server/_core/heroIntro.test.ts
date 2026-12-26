import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scheduleHeroIntro, HERO_VIDEO_HOLD_MS, HERO_VIDEO_LOAD_TIMEOUT_MS } from "../../client/src/lib/heroIntro";

class TestVideo extends EventTarget {
  readyState = 0;
  error?: unknown;
  start() {
    this.readyState = 2;
    this.dispatchEvent(new Event("loadeddata"));
  }
}

describe("homepage cinematic opening", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("holds fully available footage for one second, regardless of a delayed load", () => {
    const video = new TestVideo();
    const reveal = vi.fn();
    scheduleHeroIntro(video, reveal);
    vi.advanceTimersByTime(1800);
    expect(reveal).not.toHaveBeenCalled();
    video.start();
    vi.advanceTimersByTime(HERO_VIDEO_HOLD_MS - 1);
    expect(reveal).not.toHaveBeenCalled();
    video.dispatchEvent(new Event("playing"));
    vi.advanceTimersByTime(1);
    expect(reveal).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it("handles a cached first frame", () => {
    const video = new TestVideo();
    video.readyState = 2;
    const reveal = vi.fn();
    scheduleHeroIntro(video, reveal);
    vi.advanceTimersByTime(HERO_VIDEO_HOLD_MS);
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it("does not hide the homepage if the video stalls or fails", () => {
    const stalled = new TestVideo();
    const stalledReveal = vi.fn();
    scheduleHeroIntro(stalled, stalledReveal);
    vi.advanceTimersByTime(HERO_VIDEO_LOAD_TIMEOUT_MS);
    expect(stalledReveal).toHaveBeenCalledTimes(1);

    const failed = new TestVideo();
    const failedReveal = vi.fn();
    scheduleHeroIntro(failed, failedReveal);
    failed.dispatchEvent(new Event("error"));
    expect(failedReveal).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(failedReveal).toHaveBeenCalledTimes(1);
  });

  it("supports skipping the opening and cancels pending timers on unmount", () => {
    const video = new TestVideo();
    const reveal = vi.fn();
    const intro = scheduleHeroIntro(video, reveal);
    intro.revealNow();
    expect(reveal).toHaveBeenCalledTimes(1);
    video.start();
    vi.advanceTimersByTime(5000);
    expect(reveal).toHaveBeenCalledTimes(1);
    const nextReveal = vi.fn();
    const next = scheduleHeroIntro(video, nextReveal);
    next.dispose();
    vi.advanceTimersByTime(5000);
    expect(nextReveal).not.toHaveBeenCalled();
  });
});
