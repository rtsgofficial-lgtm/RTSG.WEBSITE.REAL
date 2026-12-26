import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { observeHomeCardReveals } from "../../client/src/lib/homeCardReveal";

class FakeCard {
  dataset: Record<string, string> = {};
  closest() { return this; }
}
class FakeMediaQuery extends EventTarget {
  matches = false;
}
class FakeRoot extends EventTarget {
  cards = [new FakeCard(), new FakeCard(), new FakeCard()];
  querySelectorAll() { return this.cards; }
}
class FakeObserver {
  static current: FakeObserver;
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  constructor(private callback: (entries: Array<{target: FakeCard; isIntersecting: boolean; intersectionRatio: number}>) => void) {
    FakeObserver.current = this;
  }
  emit(target: FakeCard, intersectionRatio: number) {
    this.callback([{ target, isIntersecting: intersectionRatio > 0, intersectionRatio }]);
  }
}

describe("homepage card entrances", () => {
  let root: FakeRoot;
  let preference: FakeMediaQuery;
  beforeEach(() => {
    root = new FakeRoot();
    preference = new FakeMediaQuery();
    vi.stubGlobal("window", { matchMedia: () => preference });
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    vi.stubGlobal("Element", FakeCard);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("waits for each card to enter and reveals it only once", () => {
    const dispose = observeHomeCardReveals(root as unknown as HTMLElement);
    const observer = FakeObserver.current;
    expect(root.cards.map(card => card.dataset.homeRevealState)).toEqual(["pending", "pending", "pending"]);
    observer.emit(root.cards[0], .03);
    expect(root.cards[0].dataset.homeRevealState).toBe("pending");
    observer.emit(root.cards[0], .25);
    expect(root.cards[0].dataset.homeRevealState).toBe("revealed");
    expect(root.cards[1].dataset.homeRevealState).toBe("pending");
    observer.emit(root.cards[0], 0);
    observer.emit(root.cards[0], .5);
    expect(observer.unobserve).toHaveBeenCalledTimes(1);
    dispose();
    expect(observer.disconnect).toHaveBeenCalledTimes(1);
    expect(root.cards[0].dataset.homeRevealState).toBeUndefined();
  });

  it("immediately displays pending cards when reduced motion is enabled", () => {
    const dispose = observeHomeCardReveals(root as unknown as HTMLElement);
    preference.matches = true;
    preference.dispatchEvent(new Event("change"));
    expect(root.cards.map(card => card.dataset.homeRevealState)).toEqual(["ready", "ready", "ready"]);
    dispose();
  });

  it("leaves cards visible for reduced motion or unsupported observers", () => {
    preference.matches = true;
    observeHomeCardReveals(root as unknown as HTMLElement)();
    expect(root.cards.every(card => !card.dataset.homeRevealState)).toBe(true);
    preference.matches = false;
    vi.stubGlobal("IntersectionObserver", undefined);
    observeHomeCardReveals(root as unknown as HTMLElement)();
    expect(root.cards.every(card => !card.dataset.homeRevealState)).toBe(true);
  });
});
