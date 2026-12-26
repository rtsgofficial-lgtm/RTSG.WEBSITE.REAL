export type StoryLayout = { starts: number[]; viewport: number; width?: number };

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

/** A single reversible timeline. Each scene begins its dissolve once both copies are pinned. */
export function storyPosition(y: number, { starts, viewport }: StoryLayout) {
  let position = 0;
  for (let index = 1; index < starts.length; index++) {
    const start = starts[index] + viewport * .04;
    const end = starts[index] + viewport * .70;
    if (y < start) break;
    position = index - 1 + smoothstep((y - start) / Math.max(1, end - start));
    if (y < end) break;
  }
  return position;
}

/** Continuous camera travel also advances during the readable, fully pinned part of a scene. */
export function storyTravel(y: number, { starts, viewport }: StoryLayout, index: number) {
  const start = (starts[index] ?? 0) - viewport * .35;
  const end = (starts[index + 1] ?? (starts[index] ?? 0) + viewport * 1.5) + viewport * .7;
  return smoothstep((y - start) / Math.max(1, end - start));
}

/** Never let the spring overshoot the actual scroll by too much on fast flings or anchor jumps. */
export function dampedScroll(y: number, springY: number, viewport: number) {
  return y + clamp(springY - y, -viewport * .22, viewport * .22);
}

/** Keep the lower layer fully opaque until the upper layer has completed its dissolve. */
export function visualOpacity(position: number, index: number) {
  const delta = position - index;
  if (delta >= 1 || delta <= -1) return 0;
  return delta >= 0 ? 1 : 1 + delta;
}

/** Only overlap the tails of the text fades; the artwork blends throughout. */
export function textOpacity(position: number, index: number) {
  const delta = position - index;
  return delta < 0
    ? smoothstep((delta + .58) / .58)
    : 1 - smoothstep(delta / .62);
}

export function textOffset(position: number, index: number) {
  const delta = clamp(position - index, -1, 1);
  return delta === 0 ? 0 : -64 * delta;
}

/** Brand scenes share one real foreground mark. Interpolate its pose, not two images.
 * Anchors are viewport-relative x coordinates measured from the center; null = non-brand. */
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
    ? (mix(.035, -.035, travel) + arc * Math.sign(direction) * .04) * (layout.width ?? 390)
    : (baseX + mix(.018, -.018, travel)) * (layout.width ?? 1024);
  const vertical = (mix(.065, -.075, travel) - arc * .045 + (1 - presence) * .035) * layout.viewport;
  return {
    opacity: presence,
    x,
    y: vertical,
    scale: mix(1.13, .91, travel) + arc * .12 - (1 - presence) * .17,
    rotate: mix(3, -3, travel) + arc * Math.sign(direction) * 3,
  };
}
