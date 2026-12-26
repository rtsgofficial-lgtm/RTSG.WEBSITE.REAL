import { useEffect, useState } from "react";

const VIDEO_SRC = "https://rs.rtsg.org/glossy-red-liquid-morphing-abstract-background-2026-01-28-03-03-51-utc_2d2a24cb.mp4";

export default function CollectionBackground() {
  const [reduceMotion, setReduceMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduceMotion(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return (
    <div className="collection-backdrop" aria-hidden="true">
      {!reduceMotion && (
        <video autoPlay loop muted playsInline disablePictureInPicture className="collection-video">
          <source src={VIDEO_SRC} type="video/mp4" />
        </video>
      )}
      <div className="collection-vignette" />
    </div>
  );
}
