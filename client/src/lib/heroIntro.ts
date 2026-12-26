export const HERO_VIDEO_HOLD_MS = 1000;
export const HERO_VIDEO_LOAD_TIMEOUT_MS = 2500;

type HeroVideo = EventTarget & { readyState: number; error?: unknown };

/** Reveal after a full second of available footage, or promptly if media fails. */
export function scheduleHeroIntro(video: HeroVideo, onReveal: () => void) {
  let finished = false;
  let openingTimer: ReturnType<typeof setTimeout> | undefined;
  let loadTimer: ReturnType<typeof setTimeout> | undefined;

  function dispose() {
    finished = true;
    clearTimeout(openingTimer);
    clearTimeout(loadTimer);
    video.removeEventListener("loadeddata", beginOpening);
    video.removeEventListener("playing", beginOpening);
    video.removeEventListener("error", revealNow);
  }

  function revealNow() {
    if (finished) return;
    dispose();
    onReveal();
  }

  function beginOpening() {
    if (finished || openingTimer !== undefined) return;
    clearTimeout(loadTimer);
    openingTimer = setTimeout(revealNow, HERO_VIDEO_HOLD_MS);
  }

  loadTimer = setTimeout(revealNow, HERO_VIDEO_LOAD_TIMEOUT_MS);
  video.addEventListener("loadeddata", beginOpening);
  video.addEventListener("playing", beginOpening);
  video.addEventListener("error", revealNow);
  if (video.error) revealNow();
  else if (video.readyState >= 2) beginOpening();

  return { dispose, revealNow };
}
