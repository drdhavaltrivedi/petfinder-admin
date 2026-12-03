"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Swipeable photo carousel: snap scrolling, arrows on desktop, dots and a counter. */
export function PhotoCarousel({ photos, name }: { photos: string[]; name: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const count = photos.length;

  const go = useCallback((i: number) => {
    const el = track.current;
    if (!el) return;
    const next = Math.max(0, Math.min(count - 1, i));
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
  }, [count]);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const onScroll = () => setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") { e.preventDefault(); go(index + 1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); go(index - 1); }
  };

  return (
    <div className="pf-gallery" role="region" aria-roledescription="carousel" aria-label={`Photos of ${name}`}>
      <div ref={track} className="pf-photos" tabIndex={count > 1 ? 0 : -1} onKeyDown={onKey}>
        {photos.map((src, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={src} src={src} alt={`Photo ${i + 1} of ${count} of ${name}`} loading={i === 0 ? "eager" : "lazy"} draggable={false} />
        ))}
      </div>
      {count > 1 && (
        <>
          <span className="pf-count" aria-live="polite">{index + 1} / {count}</span>
          <button type="button" className="pf-arrow pf-prev" aria-label="Previous photo" onClick={() => go(index - 1)} disabled={index === 0}>‹</button>
          <button type="button" className="pf-arrow pf-next" aria-label="Next photo" onClick={() => go(index + 1)} disabled={index === count - 1}>›</button>
          <div className="pf-dots">
            {photos.map((src, i) => (
              <button key={src} type="button" aria-label={`Show photo ${i + 1}`} aria-current={i === index} className={i === index ? "on" : ""} onClick={() => go(i)} />
            ))}
          </div>
          {index === 0 && <span className="pf-swipe">Swipe for more photos</span>}
        </>
      )}
    </div>
  );
}
