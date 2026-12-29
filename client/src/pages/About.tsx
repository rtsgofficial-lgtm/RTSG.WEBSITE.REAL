import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "wouter";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Streamdown } from "streamdown";
import {
  ABOUT_EDITORIAL_SLUG, ABOUT_INTRO_TITLE, ABOUT_INTRO_MOTTO,
  ABOUT_INTRO_STATEMENT, ABOUT_INTRO_PARAGRAPHS, ABOUT_INTRO_CONTENT,
} from "@shared/aboutIntro";
import { ABOUT_CHAPTERS as CHAPTERS, type Chapter } from "@shared/aboutChapters";
import { activeStoryScenes, storyPosition, storyScenePose, storyLogoPose, clamp, STORY_TRANSITION_END, type StoryLayout } from "@shared/storyTimeline";

const VIDEO_SRC = "https://rs.rtsg.org/glossy-red-liquid-morphing-abstract-background-2026-01-28-03-03-51-utc_2d2a24cb.mp4";
const RTSG_LOGO = "https://rs.rtsg.org/whiteandredrtsg_c075c4b3.png";
const RTSG_GRAIN_ART = "https://rs.rtsg.org/RTSG%20Black%20And%20White%20Grain%20ith%20colored%20logo.png";
const HAT_IMAGE = "https://rs.rtsg.org/products/classic-dad-hat-black-left-front-6a2194f8c4849.png";
const HAT_FALLBACK = "https://rs.rtsg.org/products/classic-dad-hat-black-right-front-6a2194f8c4019.png";
const YOUTUBE_FALLBACK = "https://i.ytimg.com/vi/-XL6K1gbT-M/hqdefault.jpg";

function ChapterLink({ chapter }: { chapter: Chapter }) {
  const external = chapter.href.startsWith("https://");
  const content = <>{chapter.action}{external ? <ArrowUpRight size={19} /> : <ArrowRight size={19} />}</>;
  return external ? (
    <a className="story-link" href={chapter.href} target="_blank" rel="noopener noreferrer">{content}</a>
  ) : (
    <Link className="story-link" href={chapter.href}>{content}</Link>
  );
}

/** Keep the composition intact, even when a remote artwork URL is unavailable. */
function ArtImage({ src, fallback, alt = "", className }: { src: string; fallback?: string; alt?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const current = failed ? fallback : src;
  if (!current || fallbackFailed) return null;
  return <img className={className} src={current} alt={alt} loading="lazy" decoding="async" onError={() => {
    if (failed || !fallback || fallback === src) setFallbackFailed(true);
    else setFailed(true);
  }} />;
}

function BrandLogo() {
  const [failed, setFailed] = useState(false);
  return <div className="story-brand-logo">
    {failed ? <span className="story-wordmark">RTSG</span> : <img src={RTSG_LOGO} alt="RTSG" loading="lazy" decoding="async" onError={() => setFailed(true)} />}
  </div>;
}

function SceneBackdrop({ chapter, artwork }: { chapter: Chapter; artwork: string[] }) {
  if (chapter.kind === "brand") {
    const images = artwork.slice(0, 4);
    return (
      <div className="story-brand-background">
        {images.length > 0 ? (
          <div className="story-mosaic" data-count={images.length} aria-hidden="true">
            {images.map((src, i) => <ArtImage key={src} src={src} className={"story-mosaic-image story-mosaic-image--" + i} />)}
          </div>
        ) : (
          <ArtImage src={RTSG_GRAIN_ART} className="story-brand-fallback" />
        )}
      </div>
    );
  }
  if (chapter.kind === "shop") return <div className="story-shop-light" />;
  return chapter.image ? <ArtImage key={chapter.image} src={chapter.image} fallback={chapter.id === "articles" ? "/media/about/library.png" : undefined} className="story-photo" /> : null;
}

function chapterClasses(chapter: Chapter) {
  return [
    `story-chapter--${chapter.kind}`,
    `story-chapter--${chapter.id}`,
    chapter.align === "right" ? "story-chapter--right" : "",
  ].join(" ");
}

type StorySceneData = { chapter: Chapter; artwork: string[] };

function SceneVisual({ chapter, artwork, sharedLogo = false }: StorySceneData & { sharedLogo?: boolean }) {
  return <>
    <div className="story-backdrop" aria-hidden="true">
      <SceneBackdrop chapter={chapter} artwork={artwork} />
    </div>
    <div className="story-shade" aria-hidden="true" />
    {chapter.kind === "brand" && !sharedLogo && <div className="story-signature"><BrandLogo /></div>}
    {chapter.kind === "shop" && <div className="story-product">
      <ArtImage src={HAT_IMAGE} fallback={HAT_FALLBACK} alt={sharedLogo ? "" : "Black embroidered RTSG hat, three-quarter view"} className="story-hat" />
    </div>}
  </>;
}

function StoryScene({ scene, continuous }: { scene: StorySceneData; continuous: boolean }) {
  const { chapter } = scene;
  return (
    <section id={`story-${chapter.id}`} className={`story-chapter ${chapterClasses(chapter)}`} aria-labelledby={`title-${chapter.id}`}>
      <div className="story-frame">
        {!continuous && <>
          <SceneVisual {...scene} />
          <div className="story-noise" aria-hidden="true" />
        </>}
        <div className="story-copy" onFocusCapture={event => {
          // All links remain reachable by keyboard; present their chapter
          // immediately instead of leaving focus on invisible text.
          if (!continuous || Number(event.currentTarget.style.opacity) > .85) return;
          const section = event.currentTarget.closest(".story-chapter");
          const stage = section?.closest(".story-chapters")?.querySelector<HTMLElement>(".story-stage");
          if (section && stage) {
            window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY + stage.clientHeight * (STORY_TRANSITION_END + .065), behavior: "instant" });
          }
        }}>
          <p className="story-platform">{chapter.name}</p>
          <h2 id={`title-${chapter.id}`}>{chapter.heading}</h2>
          <p className="story-description">{chapter.description}</p>
          <div className="story-copy-actions">
            <ChapterLink chapter={chapter} />
            {chapter.credit && <a className="story-credit" href={chapter.credit.href} target="_blank" rel="noopener noreferrer">{chapter.credit.text}</a>}
          </div>
        </div>
      </div>
    </section>
  );
}

const STATIC_STORY_QUERY = "(max-height: 620px), (prefers-reduced-motion: reduce)";
function subscribeStaticStory(callback: () => void) {
  const query = window.matchMedia(STATIC_STORY_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
function getStaticStory() {
  return window.matchMedia(STATIC_STORY_QUERY).matches;
}

const pixel = (n: number) => `${Math.round(n * 100) / 100}px`;
const scalar = (n: number) => String(Math.round(n * 10000) / 10000);
const translate = (x: number, y: number) => `translate3d(${pixel(x)}, ${pixel(y)}, 0)`;
const spatial = (x: number, y: number, scale: number, rotate = 0) =>
  `${translate(x, y)} scale(${scalar(scale)}) rotate(${scalar(rotate)}deg)`;

function StorySequence({ scenes }: { scenes: StorySceneData[] }) {
  const staticStory = useSyncExternalStore(subscribeStaticStory, getStaticStory, () => true);
  const stageRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);

  // One passive listener, one animation frame, one layout snapshot. React
  // never renders a frame of animation; only two visual/text layers update.
  useLayoutEffect(() => {
    if (staticStory) return;
    const timeline = timelineRef.current;
    const stage = stageRef.current;
    if (!timeline || !stage) return;
    const sections = Array.from(timeline.querySelectorAll<HTMLElement>(".story-chapter"));
    const layers = Array.from(stage.querySelectorAll<HTMLElement>(".story-visual-layer")).map((layer, index) => {
      const copy = sections[index].querySelector<HTMLElement>(".story-copy")!;
      return {
        layer,
        backdrop: layer.querySelector<HTMLElement>(".story-backdrop"),
        product: layer.querySelector<HTMLElement>(".story-product"),
        copy,
        title: copy.querySelector<HTMLElement>("h2")!,
        description: copy.querySelector<HTMLElement>(".story-description")!,
        actions: copy.querySelector<HTMLElement>(".story-copy-actions")!,
        direction: (scenes[index].chapter.align === "right" ? -1 : 1) as 1 | -1,
      };
    });
    const logo = stage.querySelector<HTMLElement>(".story-shared-signature")!;
    const progress = stage.querySelector<HTMLElement>(".story-progress-fill")!;
    const anchors = scenes.map(({ chapter }) => chapter.kind === "brand" ? (chapter.align === "right" ? -.26 : .27) : null);
    let layout: StoryLayout = { starts: [], viewport: 1, width: 1 };
    let bottom = 0;
    let active: number[] = [];
    let frame = 0;
    let lastY = Number.NaN;
    let disposed = false;

    function hide(index: number) {
      const { layer, copy } = layers[index];
      layer.style.opacity = "0";
      layer.style.visibility = "hidden";
      layer.removeAttribute("data-active");
      copy.style.opacity = "0";
      copy.style.pointerEvents = "none";
      copy.removeAttribute("data-active");
    }

    function render() {
      frame = 0;
      if (disposed || !layout.starts.length) return;
      const y = window.scrollY;
      if (y === lastY) return;
      lastY = y;
      // Stop processing when the story is well outside the viewport. Render
      // once near the boundary so fast native flings never leave stale art.
      if (y < layout.starts[0] - layout.viewport * 1.5 || y > bottom + layout.viewport) return;

      const position = storyPosition(y, layout);
      const next = activeStoryScenes(position, layers.length);
      for (const index of active) if (!next.includes(index)) hide(index);
      active = next;
      for (const index of next) {
        const nodes = layers[index];
        const { camera, product, copy, opacity } = storyScenePose(position, y, layout, index, nodes.direction);
        if (nodes.layer.dataset.active !== "true") {
          nodes.layer.dataset.active = "true";
          nodes.copy.dataset.active = "true";
          nodes.layer.style.visibility = "visible";
        }
        nodes.layer.style.opacity = scalar(opacity);
        if (nodes.backdrop) nodes.backdrop.style.transform = spatial(camera.x, camera.y, camera.scale);
        if (nodes.product) nodes.product.style.transform = spatial(product.x, product.y, product.scale, product.rotate);
        nodes.copy.style.opacity = scalar(copy.opacity);
        nodes.copy.style.pointerEvents = copy.opacity >= .6 ? "auto" : "none";
        nodes.copy.style.transform = translate(0, copy.y);
        nodes.title.style.transform = spatial(0, copy.titleY, copy.titleScale);
        nodes.description.style.transform = translate(0, copy.descriptionY);
        nodes.actions.style.transform = translate(0, copy.actionsY);
      }

      const mark = storyLogoPose(position, y, layout, anchors);
      logo.style.opacity = scalar(mark.opacity);
      logo.style.visibility = mark.opacity > 0 ? "visible" : "hidden";
      if (mark.opacity > 0) {
        logo.dataset.active = "true";
        logo.style.transform = spatial(mark.x, mark.y, mark.scale, mark.rotate);
      } else logo.removeAttribute("data-active");
      const travel = clamp((y - layout.starts[0]) / Math.max(1, bottom - layout.viewport - layout.starts[0]));
      progress.style.transform = `scaleX(${scalar(travel)})`;
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(render);
    }

    function measure() {
      // Geometry is read only on layout changes, never in the scroll loop.
      const y = window.scrollY;
      layout = {
        starts: sections.map(node => node.getBoundingClientRect().top + y),
        viewport: stage!.clientHeight || window.innerHeight,
        width: stage!.clientWidth || window.innerWidth,
      };
      bottom = timeline!.getBoundingClientRect().bottom + y;
      lastY = Number.NaN;
      schedule();
    }

    layers.forEach((_, index) => hide(index));
    measure();
    // Always paint immediately, including when returning from browser history
    // or opening a deep link directly into a chapter.
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    render();
    const observer = new ResizeObserver(measure);
    observer.observe(timeline);
    observer.observe(stage);
    const introduction = timeline.closest(".about-editorial")?.querySelector(".about-intro");
    if (introduction) observer.observe(introduction);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    window.addEventListener("pageshow", measure);
    return () => {
      disposed = true;
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", measure);
      window.removeEventListener("pageshow", measure);
      if (frame) cancelAnimationFrame(frame);
      // Switching to the non-pinned layout (reduced motion or a short screen)
      // reuses the semantic chapter DOM. Clear its imperative styles so every
      // link and paragraph is immediately visible, including inactive scenes.
      for (const nodes of layers) {
        nodes.copy.removeAttribute("data-active");
        nodes.copy.style.removeProperty("opacity");
        nodes.copy.style.removeProperty("transform");
        nodes.copy.style.removeProperty("pointer-events");
        for (const child of [nodes.title, nodes.description, nodes.actions]) {
          child.style.removeProperty("transform");
        }
      }
    };
  }, [staticStory, scenes.length]);

  return <div className={`story-chapters ${staticStory ? "story-sequence--static" : "story-sequence--continuous"}`}>
    {!staticStory && <div className="story-stage-track" aria-hidden="true">
      <div ref={stageRef} className="story-stage">
        {scenes.map(scene => <div className={`story-visual-layer ${chapterClasses(scene.chapter)}`} key={scene.chapter.id}>
          <SceneVisual {...scene} sharedLogo />
        </div>)}
        <div className="story-shared-signature"><BrandLogo /></div>
        <div className="story-noise" />
        <div className="story-progress"><div className="story-progress-fill" /></div>
      </div>
    </div>}
    <div ref={timelineRef} className="story-timeline">
      {scenes.map(scene => <StoryScene key={scene.chapter.id} scene={scene} continuous={!staticStory} />)}
    </div>
  </div>;
}

function imageUrls(values: (string | null | undefined)[]) {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value && /^https:\/\//i.test(value))))).slice(0, 4);
}

const INTRO_REST = { opacity: 1, y: 0 };
const INTRO_OFFSET = { opacity: 0, y: 24 };

// Reveal once, without holding up the rest of the page. On a phone the later
// paragraphs make their entrance when the reader actually reaches them.
function introEntrance(index: number, reducedMotion: boolean | null) {
  return {
    initial: reducedMotion ? false as const : INTRO_OFFSET,
    animate: reducedMotion ? INTRO_REST : undefined,
    whileInView: INTRO_REST,
    viewport: { once: true, amount: .1 },
    transition: {
      duration: reducedMotion ? 0 : .43,
      delay: reducedMotion ? 0 : Math.min(index * .035, .12),
      ease: [0.16, 1, 0.3, 1] as const,
    },
  };
}

function useIntroFilm(reducedMotion: boolean | null) {
  const introRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const artRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const intro = introRef.current;
    const video = videoRef.current;
    const art = artRef.current;
    if (reducedMotion || !intro || !video || !art) return;
    let visible = false;
    let frame = 0;
    let start = 0;
    let height = 1;
    const measure = () => {
      start = intro.getBoundingClientRect().top + window.scrollY;
      height = Math.max(1, intro.offsetHeight);
    };
    const render = () => {
      frame = 0;
      if (!visible) return;
      const t = clamp((window.scrollY - start) / height);
      art.style.transform = spatial(t * -18, t * -38, 1 + t * .095);
    };
    const schedule = () => {
      if (visible && !frame) frame = requestAnimationFrame(render);
    };
    const syncPlayback = () => {
      if (visible && !document.hidden) void video.play().catch(() => {});
      else video.pause();
    };
    measure();
    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      syncPlayback();
      if (visible) schedule();
    });
    observer.observe(intro);
    const resize = new ResizeObserver(() => { measure(); schedule(); });
    resize.observe(intro);
    window.addEventListener("scroll", schedule, { passive: true });
    document.addEventListener("visibilitychange", syncPlayback);
    return () => {
      observer.disconnect();
      resize.disconnect();
      window.removeEventListener("scroll", schedule);
      document.removeEventListener("visibilitychange", syncPlayback);
      if (frame) cancelAnimationFrame(frame);
      video.pause();
      art.style.transform = "";
    };
  }, [reducedMotion]);

  return { introRef, videoRef, artRef };
}

export default function About() {
  const { data: intro } = trpc.pages.getBySlug.useQuery({ slug: ABOUT_EDITORIAL_SLUG });
  const customIntro = intro?.content != null && intro.content !== ABOUT_INTRO_CONTENT;
  const { data: posts } = trpc.substack.getRecentPosts.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const { data: videos } = trpc.youtube.getRecentVideos.useQuery(undefined, { staleTime: 5 * 60_000, retry: 1 });
  const reducedMotion = useReducedMotion();
  const { introRef, videoRef, artRef } = useIntroFilm(reducedMotion);
  const postArtwork = imageUrls((posts ?? []).map(post => post.imageUrl));
  const videoArtwork = imageUrls((videos ?? []).map(video => video.thumbnail || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`));
  // Skip obvious tiny / unusually wide screenshots in the publication's body images.
  const articleImage = (posts ?? []).flatMap(post => post.bodyImages).find(url => {
    if (!/^https:\/\//i.test(url)) return false;
    const dimensions = url.match(/_(\d+)x(\d+)\./);
    if (!dimensions) return true;
    const width = Number(dimensions[1]);
    const height = Number(dimensions[2]);
    return width >= 500 && height >= 300 && width / height < 2.5;
  });
  const chapters = CHAPTERS.map(chapter => chapter.id === "articles" && articleImage
    ? { ...chapter, image: articleImage, credit: undefined }
    : chapter);

  return (
    <div className="about-editorial">
      <section ref={introRef} className="about-intro">
        {!reducedMotion && <video ref={videoRef} className="about-intro-video" autoPlay muted loop playsInline preload="none" aria-hidden="true">
          <source src={VIDEO_SRC} type="video/mp4" />
        </video>}
        <div className="about-intro-art" aria-hidden="true">
          <div className="about-intro-art-stage">
            <img ref={artRef} className="about-intro-monument" src="/media/about/soviets.png" alt="" decoding="async" />
          </div>
        </div>
        <div className="about-intro-wash" aria-hidden="true" />
        <div className="editorial-grain" aria-hidden="true" />
        <div className="about-intro-content">
          <motion.h1 {...introEntrance(0, reducedMotion)}>{intro?.title ?? ABOUT_INTRO_TITLE}</motion.h1>
          {customIntro ? (
            <motion.div className="about-custom-intro prose prose-invert max-w-none" {...introEntrance(1, reducedMotion)}>
              <Streamdown>{intro.content ?? ""}</Streamdown>
            </motion.div>
          ) : (
            <>
              <motion.p className="about-motto" {...introEntrance(1, reducedMotion)}>{ABOUT_INTRO_MOTTO}</motion.p>
              <motion.p className="about-statement" {...introEntrance(2, reducedMotion)}>{ABOUT_INTRO_STATEMENT}</motion.p>
              <div className="about-manifesto">
                {ABOUT_INTRO_PARAGRAPHS.map((paragraph, index) => (
                  <motion.p key={paragraph} {...introEntrance(index + 3, reducedMotion)}>
                    {paragraph}
                  </motion.p>
                ))}
              </div>
            </>
          )}
          <motion.a className="story-link story-link--intro" href="#story-substack" {...introEntrance(3, reducedMotion)}>Explore RTSG <ArrowDown size={19} /></motion.a>
        </div>
      </section>

      <StorySequence scenes={chapters.map(chapter => ({
        chapter,
        artwork: chapter.id === "substack" ? postArtwork :
          chapter.id === "youtube" ? (videoArtwork.length ? videoArtwork : [YOUTUBE_FALLBACK]) : [],
      }))} />

      <section className="about-closing">
        <motion.h2 {...introEntrance(0, reducedMotion)}>Be part of RTSG.</motion.h2>
        <motion.div className="about-closing-links" {...introEntrance(1, reducedMotion)}>
          <Link className="story-link" href="/donate">Support RTSG <ArrowRight size={19} /></Link>
          <Link className="story-link" href="/contact">Contact us <ArrowRight size={19} /></Link>
        </motion.div>
      </section>
    </div>
  );
}
