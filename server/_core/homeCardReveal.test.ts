import { afterEach, describe, expect, it, vi } from "vitest";
import { getHomeCardRevealProgress, observeHomeCardReveals } from "../../client/src/lib/homeCardReveal";

afterEach(() => vi.unstubAllGlobals());

describe("homepage card reveal", () => {
  it("tracks how far the card has entered and caps the reveal distance for tall cards", () => {
    expect(getHomeCardRevealProgress(850, 200, 800)).toBe(0);
    expect(getHomeCardRevealProgress(700, 200, 800)).toBe(0.5);
    expect(getHomeCardRevealProgress(600, 200, 800)).toBe(1);
    expect(getHomeCardRevealProgress(480, 900, 800)).toBe(1);
  });

  it("unfolds and folds again on scroll, and clears the effect for reduced motion", () => {
    let top = 850;
    let frame: FrameRequestCallback | undefined;
    const motion = Object.assign(new EventTarget(), { matches: false });
    const browser = Object.assign(new EventTarget(), {
      matchMedia: () => motion,
      requestAnimationFrame: (callback: FrameRequestCallback) => {
        frame = callback;
        return 1;
      },
      cancelAnimationFrame: vi.fn(),
    });
    const style = new Map<string, string>();
    const card = {
      dataset: {} as DOMStringMap,
      style: { setProperty: style.set.bind(style), removeProperty: style.delete.bind(style) },
      getBoundingClientRect: () => ({ top, height: 200 }),
    };
    vi.stubGlobal("window", browser);
    vi.stubGlobal("document", { documentElement: { clientHeight: 800 } });

    const dispose = observeHomeCardReveals({ querySelectorAll: () => [card] } as unknown as HTMLElement);
    const scrollTo = (position: number) => {
      top = position;
      browser.dispatchEvent(new Event("scroll"));
      frame?.(0);
    };

    expect(card.dataset.homeRevealState).toBe("folded");
    scrollTo(700);
    expect(card.dataset.homeRevealState).toBe("unfolding");
    expect(style.get("--card-reveal-progress")).toBe("0.5");
    scrollTo(600);
    expect(card.dataset.homeRevealState).toBeUndefined();
    scrollTo(700);
    expect(style.get("--card-reveal-progress")).toBe("0.5");
    scrollTo(850);
    expect(card.dataset.homeRevealState).toBe("folded");

    motion.matches = true;
    motion.dispatchEvent(new Event("change"));
    frame?.(0);
    expect(card.dataset.homeRevealState).toBeUndefined();
    expect(style.size).toBe(0);
    dispose();
  });
});
