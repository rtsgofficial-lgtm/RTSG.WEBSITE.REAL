import { describe, expect, it } from "vitest";
import { storyPosition, textOpacity, visualOpacity, textOffset, storyTravel, storyLogoPose, activeStoryScenes, storyScenePose, STORY_TRANSITION_START, STORY_TRANSITION_END } from "../../shared/storyTimeline";

describe("continuous About story", () => {
  const layout = { starts: [1000, 2300, 3500], viewport: 800 };
  it("holds each chapter and eases across boundaries", () => {
    expect(storyPosition(900, layout)).toBe(0);
    expect(storyPosition(2300 + 800 * STORY_TRANSITION_START, layout)).toBe(0);
    expect(storyPosition(2300 + 800 * (STORY_TRANSITION_START + STORY_TRANSITION_END) / 2, layout)).toBeCloseTo(.5);
    expect(storyPosition(2300 + 800 * STORY_TRANSITION_END, layout)).toBe(1);
    expect(storyPosition(3900, layout)).toBeGreaterThan(1);
    expect(storyPosition(5000, layout)).toBe(2);
  });
  it("never exposes a gap in the artwork during a dissolve", () => {
    for (let i = 0; i <= 200; i++) {
      const position = i / 100;
      const layers = [0, 1, 2].map(index => visualOpacity(position, index));
      expect(layers).toContain(1);
      expect(layers.filter(value => value > 0).length).toBeLessThanOrEqual(2);
      expect(layers.reduce((remaining, opacity) => remaining * (1 - opacity), 1)).toBe(0);
    }
  });
  it("ends text transitions cleanly, with restrained movement and overlap", () => {
    expect(textOpacity(0, 0)).toBe(1);
    expect(textOpacity(0, 1)).toBe(0);
    expect(textOpacity(1, 0)).toBe(0);
    expect(textOpacity(1, 1)).toBe(1);
    expect(textOpacity(.5, 0)).toBeGreaterThan(0);
    expect(textOpacity(.5, 1)).toBeGreaterThan(0);
    expect(textOffset(1, 1)).toBe(0);
    expect(textOffset(0, 1)).toBe(64);
    expect(textOffset(1, 0)).toBe(-64);
  });
  it("continues moving through a held chapter but is entirely synchronized to the current scroll", () => {
    expect(storyPosition(1200, layout)).toBe(storyPosition(2000, layout));
    expect(storyTravel(2000, layout, 0)).toBeGreaterThan(storyTravel(1200, layout, 0));
    const first = storyScenePose(storyPosition(1800, layout), 1800, layout, 0, 1);
    const jumped = storyScenePose(storyPosition(5000, layout), 5000, layout, 2, 1);
    expect(jumped.opacity).toBe(1);
    expect(storyScenePose(storyPosition(1800, layout), 1800, layout, 0, 1)).toEqual(first);
    expect(activeStoryScenes(storyPosition(5000, layout), 3)).toEqual([2]);
    expect(activeStoryScenes(.35, 3)).toEqual([0, 1]);
    expect(activeStoryScenes(1, 3)).toEqual([1]);
  });
  it("stages typography and maintains overscanned art throughout transitions", () => {
    const mobile = { ...layout, width: 390 };
    const entering = storyScenePose(.4, 2460, mobile, 1, -1);
    const resting = storyScenePose(1, 2800, mobile, 1, -1);
    const exiting = storyScenePose(1.6, 3700, mobile, 1, -1);
    expect(entering.camera.scale).toBeGreaterThan(1.05);
    expect(entering.copy.actionsY).toBeGreaterThan(entering.copy.descriptionY);
    expect(entering.copy.descriptionY).toBeGreaterThan(entering.copy.titleY);
    expect(resting.copy.opacity).toBe(1);
    expect(resting.copy.titleScale).toBe(1);
    expect(exiting.copy.actionsY).toBeLessThan(exiting.copy.descriptionY);
    for (let i = 0; i <= 100; i++) {
      expect(activeStoryScenes(i / 50, 3).length).toBeLessThanOrEqual(2);
    }
  });
  it("keeps a single fully opaque brand mark through adjacent branded chapters", () => {
    const desktop = { ...layout, width: 1440 };
    const anchors = [.27, -.26, null];
    const start = storyLogoPose(0, 2300, desktop, anchors);
    const center = storyLogoPose(.5, 2596, desktop, anchors);
    const end = storyLogoPose(1, 2860, desktop, anchors);
    expect(start.opacity).toBe(1);
    expect(center.opacity).toBe(1);
    expect(end.opacity).toBe(1);
    expect(start.x).toBeGreaterThan(300);
    expect(Math.abs(center.x)).toBeLessThan(70);
    expect(end.x).toBeLessThan(-300);
    expect(storyLogoPose(1.5, 3796, desktop, anchors).opacity).toBe(.5);
    expect(storyLogoPose(2, 4060, desktop, anchors).opacity).toBe(0);
  });
  it("keeps the mobile signature near center but responsive in position and scale", () => {
    const mobile = { ...layout, width: 390 };
    const anchors = [.27, -.26, null];
    const first = storyLogoPose(0, 1200, mobile, anchors);
    const second = storyLogoPose(0, 2000, mobile, anchors);
    expect(Math.abs(first.x)).toBeLessThan(30);
    expect(Math.abs(second.x)).toBeLessThan(30);
    expect(second.y).toBeLessThan(first.y);
    expect(second.scale).toBeLessThan(first.scale);
    expect(first.y - second.y).toBeGreaterThan(25);
    expect(storyLogoPose(.5, 2596, mobile, anchors).opacity).toBe(1);
  });
});
