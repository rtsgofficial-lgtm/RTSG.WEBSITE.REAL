import { useEffect, useRef } from "react";

/** A restrained optical edge treatment, only visible while the page scrolls. */
export default function MobileScrollEdges({ page }: { page: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const mobile = window.matchMedia("(max-width: 767px)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timeout: ReturnType<typeof setTimeout>;
    let frame = 0;

    const reset = () => {
      element.dataset.top = "false";
      element.dataset.bottom = "false";
    };
    const onScroll = () => {
      if (!mobile.matches || reducedMotion.matches) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const remaining = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
        element.dataset.top = String(window.scrollY > 6);
        element.dataset.bottom = String(remaining > 6);
        clearTimeout(timeout);
        timeout = setTimeout(reset, 220);
      });
    };

    reset();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      reset();
    };
  }, [page]);

  return (
    <div className="mobile-scroll-edges" ref={ref} aria-hidden="true">
      <div className="mobile-scroll-edge mobile-scroll-edge--top" />
      <div className="mobile-scroll-edge mobile-scroll-edge--bottom" />
    </div>
  );
}
