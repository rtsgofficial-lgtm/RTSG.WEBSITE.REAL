export function getHomeCardRevealProgress(top: number, height: number, viewportHeight: number) {
  // Cap the reveal distance so tall cards can still open on short screens.
  const distance = Math.max(1, Math.min(height, viewportHeight * 0.4));
  return Math.min(1, Math.max(0, (viewportHeight - top) / distance));
}

export function observeHomeCardReveals(root: HTMLElement) {
  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  const cards = Array.from(root.querySelectorAll<HTMLElement>("[data-home-reveal]"));
  let frame: number | null = null;

  function update() {
    frame = null;
    const viewportHeight = document.documentElement.clientHeight;
    const progress = cards.map(card => {
      if (motionPreference.matches) return 1;
      const { top, height } = card.getBoundingClientRect();
      return getHomeCardRevealProgress(top, height, viewportHeight);
    });

    cards.forEach((card, index) => {
      const value = progress[index];
      if (value === 1) {
        delete card.dataset.homeRevealState;
        card.style.removeProperty("--card-reveal-progress");
      } else {
        card.dataset.homeRevealState = value === 0 ? "folded" : "unfolding";
        card.style.setProperty("--card-reveal-progress", String(value));
      }
    });
  }

  function scheduleUpdate() {
    if (frame === null) frame = window.requestAnimationFrame(update);
  }

  const resizeObserver = typeof ResizeObserver === "undefined"
    ? null
    : new ResizeObserver(scheduleUpdate);
  resizeObserver?.observe(root);
  cards.forEach(card => resizeObserver?.observe(card));
  window.addEventListener("scroll", scheduleUpdate, { passive: true });
  window.addEventListener("resize", scheduleUpdate);
  motionPreference.addEventListener("change", scheduleUpdate);
  update();

  return () => {
    if (frame !== null) window.cancelAnimationFrame(frame);
    resizeObserver?.disconnect();
    window.removeEventListener("scroll", scheduleUpdate);
    window.removeEventListener("resize", scheduleUpdate);
    motionPreference.removeEventListener("change", scheduleUpdate);
    for (const card of cards) {
      delete card.dataset.homeRevealState;
      card.style.removeProperty("--card-reveal-progress");
    }
  };
}
