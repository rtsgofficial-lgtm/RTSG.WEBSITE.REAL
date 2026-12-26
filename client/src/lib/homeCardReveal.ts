/** Progressive enhancement: reveal each card once as it gets into view.
 * The cards stay readable if IntersectionObserver is unavailable or motion is reduced. */
export function observeHomeCardReveals(root: HTMLElement) {
  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (motionPreference.matches || typeof IntersectionObserver === "undefined") return () => {};

  const cards = Array.from(root.querySelectorAll<HTMLElement>("[data-home-reveal]"));
  const pending = new Set(cards);

  function reveal(card: HTMLElement, immediate = false) {
    if (!pending.delete(card)) return;
    card.dataset.homeRevealState = immediate ? "ready" : "revealed";
    observer.unobserve(card);
  }

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting && entry.intersectionRatio >= .12) reveal(entry.target as HTMLElement);
    }
  }, { threshold: .12, rootMargin: "0px 0px -5% 0px" });

  for (const card of cards) {
    card.dataset.homeRevealState = "pending";
    observer.observe(card);
  }

  const revealOnFocus = (event: FocusEvent) => {
    if (!(event.target instanceof Element)) return;
    const card = event.target.closest<HTMLElement>("[data-home-reveal]");
    if (card) reveal(card, true);
  };
  const onMotionChange = () => {
    if (motionPreference.matches) {
      pending.forEach(card => reveal(card, true));
    }
  };

  root.addEventListener("focusin", revealOnFocus);
  motionPreference.addEventListener("change", onMotionChange);
  return () => {
    observer.disconnect();
    root.removeEventListener("focusin", revealOnFocus);
    motionPreference.removeEventListener("change", onMotionChange);
    for (const card of cards) delete card.dataset.homeRevealState;
  };
}
