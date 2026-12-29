export type StoryLayout = { starts: number[]; viewport: number; width?: number };

export const STORY_TRANSITION_START = .015;
export const STORY_TRANSITION_END = .44;

export function clamp(value: number, min = 0, max = 1) {
  return Math.max(min, Math.min(max, value));
}

export function smoothstep(value: number) {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}

export function mix(from: number, to: number, progress: number) {
  return from + (to - from) * progress;
}

/** One reversible, scroll-scrubbed timeline. No timers, springs or accumulated state. */
export function storyPosition(y: number, { starts, viewport }: StoryLayout) {
  let position = 0;
  for (let index = 1; index < starts.length; index++) {
    const start = starts[index] + viewport * STORY_TRANSITION_START;
    const end = starts[index] + viewport * STORY_TRANSITION_END;
    if (y < start) break;
    position = index - 1 + smoothstep((y - start) / Math.max(1, end - start));
    if (y < end) break;
  }
  return position;
}

/** Continue the camera's subtle dolly during each chapter's fully readable hold. */
export function storyTravel(y: number, { starts, viewport }: StoryLayout, index: number) {
  const chapterStart = starts[index] ?? 0;
  const start = chapterStart - (index === 0 ? viewport * .45 : 0);
  const end = (starts[index + 1] ?? chapterStart + viewport * .73) +
    (starts[index + 1] === undefined ? 0 : viewport * STORY_TRANSITION_END);
  return clamp((y - start) / Math.max(1, end - start));
}

/** Keep the lower layer opaque until the next layer fully covers it. */
export function visualOpacity(position: number, index: number) {
  const delta = position - index;
  if (delta >= 1 || delta <= -1) return 0;
  return delta >= 0 ? 1 : 1 + delta;
}

/** Text is strongly legible at rest and only its tails overlap. */
export function textOpacity(position: number, index: number) {
  const delta = position - index;
  return delta < 0
    ? smoothstep((delta + .64) / .64)
    : 1 - smoothstep(delta / .64);
}

export function textOffset(position: number, index: number) {
  const delta = clamp(position - index, -1, 1);
  return delta === 0 ? 0 : -64 * delta;
}

export function activeStoryScenes(position: number, count: number): number[] {
  if (count < 1) return [];
  const p = clamp(position, 0, count - 1);
  const lower = Math.floor(p);
  const upper = Math.ceil(p);
  return lower === upper ? [lower] : [lower, upper];
}

/**
 * A single pure pose calculation per visible scene. All values drive only
 * transforms/opacity, not layout, expensive animated filters, or React state.
 */
export function storyScenePose(
  position: number,
  y: number,
  layout: StoryLayout,
  index: number,
  direction: 1 | -1,
) {
  const width = layout.width ?? 1024;
  const mobile = width < 768;
  const height = layout.viewport;
  const t = storyTravel(y, layout, index);
  const delta = clamp(position - index, -1, 1);
  const enter = Math.max(0, -delta);
  const exit = Math.max(0, delta);
  const distance = mobile ? .64 : 1;
  // Camera: deliberate pull into focus, then travel through the artwork.
  const camera = {
    x: (mix(.021, -.021, t) + enter * .055 - exit * .032) * width * direction * distance,
    y: (mix(.025, -.025, t) + enter * .026 - exit * .038) * height * distance,
    scale: 1.045 + t * .105 + enter * .125 + exit * .08,
  };
  // Foreground product has more spatial depth than the background.
  const product = {
    x: (mix(.035, -.035, t) + enter * .115 - exit * .065) * width,
    y: (mix(.045, -.045, t) + enter * .055 - exit * .05) * height,
    scale: mix(.86, 1.09, smoothstep(t)) - enter * .12 + exit * .07,
    rotate: mix(8, -5, t) + enter * 9 - exit * 4,
  };
  // Independent typography beats give the headline the lead, followed by
  // supporting copy and the link, without any time-based delay on fast scroll.
  const copy = {
    opacity: textOpacity(position, index),
    y: (textOffset(position, index) * .72 + mix(7, -7, t)) * distance,
    titleY: -delta * 18 * distance,
    titleScale: 1 - Math.abs(delta) * .035,
    descriptionY: -delta * 36 * distance,
    actionsY: -delta * 51 * distance,
  };
  return { camera, product, copy, opacity: visualOpacity(position, index) };
}

/** One actual mark travels from brand to brand, rather than dissolving duplicates. */
export function storyLogoPose(position: number, y: number, layout: StoryLayout, anchors: (number | null)[]) {
  const p = clamp(position, 0, Math.max(0, anchors.length - 1));
  const from = Math.floor(p);
  const to = Math.min(from + 1, anchors.length - 1);
  const t = p - from;
  const a = anchors[from] ?? null;
  const b = anchors[to] ?? null;
  const presence = mix(a === null ? 0 : 1, b === null ? 0 : 1, t);
  const travel = mix(storyTravel(y, layout, from), storyTravel(y, layout, to), t);
  const mobile = (layout.width ?? 1024) < 768;
  const arc = a !== null && b !== null && from !== to ? Math.sin(Math.PI * t) : 0;
  const baseX = mix(a ?? b ?? 0, b ?? a ?? 0, t);
  const direction = (b ?? 0) - (a ?? 0);
  const x = mobile
    ? (mix(.025, -.025, travel) + arc * Math.sign(direction) * .033) * (layout.width ?? 390)
    : (baseX + mix(.018, -.018, travel)) * (layout.width ?? 1024);
  const vertical = (mix(.045, -.055, travel) - arc * (mobile ? .048 : .085) + (1 - presence) * .055) * layout.viewport;
  return {
    opacity: presence,
    x,
    y: vertical,
    scale: mix(1.17, .94, smoothstep(travel)) + arc * (mobile ? .12 : .24) - (1 - presence) * .24,
    rotate: mix(4, -3, travel) + arc * Math.sign(direction) * (mobile ? 3 : 5),
  };
}
