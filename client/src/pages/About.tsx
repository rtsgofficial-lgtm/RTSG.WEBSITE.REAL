import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "wouter";
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform, type MotionValue } from "framer-motion";
import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Streamdown } from "streamdown";
import {
  ABOUT_EDITORIAL_SLUG, ABOUT_INTRO_TITLE, ABOUT_INTRO_MOTTO,
  ABOUT_INTRO_STATEMENT, ABOUT_INTRO_PARAGRAPHS, ABOUT_INTRO_CONTENT,
} from "@shared/aboutIntro";
import { storyPosition, storyTravel, storyLogoPose, dampedScroll, visualOpacity, textOpacity, textOffset, clamp, mix, type StoryLayout } from "@shared/storyTimeline";

const VIDEO_SRC = "https://rs.rtsg.org/glossy-red-liquid-morphing-abstract-background-2026-01-28-03-03-51-utc_2d2a24cb.mp4";
const RTSG_LOGO = "https://rs.rtsg.org/whiteandredrtsg_c075c4b3.png";
const RTSG_GRAIN_ART = "https://rs.rtsg.org/RTSG%20Black%20And%20White%20Grain%20ith%20colored%20logo.png";
const HAT_IMAGE = "https://rs.rtsg.org/products/classic-dad-hat-black-left-front-6a2194f8c4849.png";
const HAT_FALLBACK = "https://rs.rtsg.org/products/classic-dad-hat-black-right-front-6a2194f8c4019.png";
const YOUTUBE_FALLBACK = "https://i.ytimg.com/vi/-XL6K1gbT-M/hqdefault.jpg";



type Chapter = {
  id: string;
  name: string;
  heading: string;
  description: string;
  href: string;
  action: string;
  kind: "brand" | "photo" | "shop";
  image?: string;
  credit?: { text: string; href: string };
  align?: "right";
};

const CHAPTERS: Chapter[] = [
  {
    id: "substack", name: "Substack", heading: "Ideas in writing.",
    description: "Long-form essays, investigations, and analysis on history, economics, politics, and the ideas shaping our world.",
    href: "https://www.media.rtsg.org", action: "Read on Substack", kind: "brand",
  },
  {
    id: "youtube", name: "YouTube", heading: "Beyond the headlines.",
    description: "Watch RTSG Media’s documentaries, video essays, and in-depth explorations of history, political economy, and contemporary issues.",
    href: "https://www.youtube.com/@RTSG_Main", action: "Explore the channel", kind: "brand", align: "right",
  },
  {
    id: "twitter", name: "X / Twitter", heading: "Join the conversation.",
    description: "Follow our latest updates, commentary, and ongoing conversations as events unfold.",
    href: "https://x.com/RTSG_Main", action: "Follow @RTSG_Main", kind: "photo",
    image: "/media/about/communications.jpg", credit: { text: "John Van Epps / Library of Congress", href: "https://lccn.loc.gov/2013647225" },
  },
  {
    id: "news", name: "RTSG News", heading: "A window on the world.",
    description: "Explore news, analysis, and reporting through RTSG’s dedicated news publication.",
    href: "https://news.rtsg.org", action: "Visit RTSG News", kind: "photo", align: "right",
    image: "/media/about/news-press.jpg", credit: { text: "Archives of Ontario. Contains information licensed under the Open Government Licence – Ontario.", href: "https://www.ontario.ca/page/open-government-licence-ontario" },
  },
  {
    id: "articles", name: "Articles", heading: "Read. Write. Discuss.",
    description: "Explore contributions from across the RTSG community, discover new perspectives, and take part in the discussion.",
    href: "/articles", action: "Browse articles", kind: "photo",
    image: "/media/about/news-press.jpg",
    credit: { text: "Archives of Ontario. Contains information licensed under the Open Government Licence – Ontario.", href: "https://www.ontario.ca/page/open-government-licence-ontario" },
  },
  {
    id: "discord", name: "Discord", heading: "Find your community.",
    description: "Meet fellow readers and viewers, discuss articles and ideas, and follow updates from the wider RTSG community.",
    href: "https://discord.gg/qhaW8GSCcA", action: "Join our Discord", kind: "photo", align: "right",
    image: "/media/about/discussion.jpg", credit: { text: "Library of Congress, 1900", href: "https://lccn.loc.gov/2002716648" },
  },
  {
    id: "resources", name: "Resources", heading: "Keep learning.",
    description: "Discover study materials, reading resources, and reference works collected by RTSG.",
    href: "/resources", action: "Explore resources", kind: "photo",
    image: "/media/about/library.png", credit: { text: "Carnegie Library, ca. 1900 / Library of Congress", href: "https://commons.wikimedia.org/wiki/File:Carnegie_Library_Allegheny_ReadingRoom_1900.jpg" },
  },
  {
    id: "patreon", name: "Patreon", heading: "Make the work possible.",
    description: "Support RTSG’s ongoing research, writing, and media projects through Patreon.",
    href: "https://www.patreon.com/RTSG_Main", action: "Support on Patreon", kind: "brand", align: "right",
  },
  {
    id: "shop", name: "Shop", heading: "Take RTSG with you.",
    description: "Explore the official RTSG shop, including our embroidered cap.",
    href: "/shop", action: "Visit the shop", kind: "shop",
  },
];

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

type LayerMotion = {
  x?: MotionValue<number>;
  y?: MotionValue<number>;
  scale?: MotionValue<number>;
  rotate?: MotionValue<number>;
};

function SceneVisual({ chapter, artwork, camera, product, sharedLogo = false }: StorySceneData & {
  camera?: LayerMotion;
  product?: LayerMotion;
  sharedLogo?: boolean;
}) {
  return <>
    <motion.div className="story-backdrop" style={camera} aria-hidden="true">
      <SceneBackdrop chapter={chapter} artwork={artwork} />
    </motion.div>
    <div className="story-shade" aria-hidden="true" />
    {chapter.kind === "brand" && !sharedLogo && <div className="story-signature"><BrandLogo /></div>}
    {chapter.kind === "shop" && <motion.div className="story-product" style={product}>
      <ArtImage src={HAT_IMAGE} fallback={HAT_FALLBACK} alt="Black embroidered RTSG hat, three-quarter view" className="story-hat" />
    </motion.div>}
  </>;
}

function StoryVisualLayer({ scene, index, position, scrollY, layout }: {
  scene: StorySceneData;
  index: number;
  position: MotionValue<number>;
  scrollY: MotionValue<number>;
  layout: MotionValue<StoryLayout>;
}) {
  const opacity = useTransform(position, p => visualOpacity(p, index));
  const visibility = useTransform(opacity, value => value > 0 ? "visible" : "hidden");
  const travel = useTransform(() => storyTravel(scrollY.get(), layout.get(), index));
  const direction = scene.chapter.align === "right" ? -1 : 1;
  // Overscanned art moves independently of the foreground, like a slow camera push.
  const scale = useTransform(travel, [0, .48, 1], [1.025, 1.12, 1.21]);
  const x = useTransform(() => mix(-1, 1, travel.get()) * Math.min(48, (layout.get().width ?? 1024) * .038) * direction);
  const y = useTransform(() => mix(.043, -.043, travel.get()) * layout.get().viewport);
  const productScale = useTransform(travel, [0, .52, 1], [.87, 1.09, .99]);
  const productX = useTransform(() => mix(.045, -.045, travel.get()) * (layout.get().width ?? 1024));
  const productY = useTransform(() => mix(.065, -.065, travel.get()) * layout.get().viewport);
  const productRotate = useTransform(travel, [0, .5, 1], [7, 0, -6]);
  return <motion.div className={`story-visual-layer ${chapterClasses(scene.chapter)}`} style={{ opacity, visibility, zIndex: index }}>
    <SceneVisual {...scene} sharedLogo
      camera={{ scale, x, y }}
      product={{ scale: productScale, x: productX, y: productY, rotate: productRotate }} />
  </motion.div>;
}

function SharedStoryLogo({ scenes, position, scrollY, layout }: {
  scenes: StorySceneData[];
  position: MotionValue<number>;
  scrollY: MotionValue<number>;
  layout: MotionValue<StoryLayout>;
}) {
  const anchors = scenes.map(({ chapter }) => chapter.kind === "brand" ? (chapter.align === "right" ? -.26 : .27) : null);
  const pose = useTransform(() => storyLogoPose(storyPosition(scrollY.get(), layout.get()), scrollY.get(), layout.get(), anchors));
  const opacity = useTransform(() => storyLogoPose(position.get(), scrollY.get(), layout.get(), anchors).opacity);
  const visibility = useTransform(opacity, value => value > 0 ? "visible" : "hidden");
  const x = useTransform(pose, p => p.x);
  const y = useTransform(pose, p => p.y);
  const scale = useTransform(pose, p => p.scale);
  const rotate = useTransform(pose, p => p.rotate);
  return <motion.div className="story-shared-signature" style={{ opacity, visibility, x, y, scale, rotate }}>
    <BrandLogo />
  </motion.div>;
}

function StoryScene({ scene, index, position, scrollY, layout, continuous }: {
  scene: StorySceneData;
  index: number;
  position: MotionValue<number>;
  scrollY: MotionValue<number>;
  layout: MotionValue<StoryLayout>;
  continuous: boolean;
}) {
  const { chapter } = scene;
  const opacity = useTransform(position, p => textOpacity(p, index));
  const travel = useTransform(() => storyTravel(scrollY.get(), layout.get(), index));
  const y = useTransform(() => {
    const mobile = (layout.get().width ?? 1024) < 768;
    const phase = storyPosition(scrollY.get(), layout.get());
    return (textOffset(phase, index) + mix(21, -21, travel.get())) * (mobile ? .64 : 1);
  });
  const stagger = useTransform(() => {
    const delta = clamp(index - storyPosition(scrollY.get(), layout.get()), -1, 1);
    return delta * ((layout.get().width ?? 1024) < 768 ? 12 : 20);
  });
  const headingY = useTransform(stagger, n => n * .32);
  const descriptionY = useTransform(stagger, n => n * .7);
  const linkY = useTransform(stagger, n => n);
  const pointerEvents = useTransform(opacity, value => value > .2 ? "auto" : "none");
  return (
    <section id={`story-${chapter.id}`} className={`story-chapter ${chapterClasses(chapter)}`} aria-labelledby={`title-${chapter.id}`}>
      <div className="story-frame">
        {!continuous && <>
          <SceneVisual {...scene} />
          <div className="story-noise" aria-hidden="true" />
        </>}
        <motion.div className="story-copy"
          style={continuous ? { y, opacity, pointerEvents } : undefined}
          onFocusCapture={event => {
            // A keyboard user can reach every chapter link, including offscreen ones.
            if (!continuous || opacity.get() > .85) return;
            const section = event.currentTarget.closest(".story-chapter");
            if (section) window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY + window.innerHeight * .72, behavior: "instant" });
          }}>
          <p className="story-platform">{chapter.name}</p>
          <motion.h2 id={`title-${chapter.id}`} style={continuous ? { y: headingY } : undefined}>{chapter.heading}</motion.h2>
          <motion.p className="story-description" style={continuous ? { y: descriptionY } : undefined}>{chapter.description}</motion.p>
          <motion.div className="story-copy-actions" style={continuous ? { y: linkY } : undefined}>
            <ChapterLink chapter={chapter} />
            {chapter.credit && <a className="story-credit" href={chapter.credit.href} target="_blank" rel="noopener noreferrer">{chapter.credit.text}</a>}
          </motion.div>
        </motion.div>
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

function StorySequence({ scenes }: { scenes: StorySceneData[] }) {
  const staticStory = useSyncExternalStore(subscribeStaticStory, getStaticStory, () => true);
  const stageRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const { scrollY } = useScroll();
  const layout = useMotionValue<StoryLayout>({ starts: [], viewport: 1, width: 1 });
  const springScroll = useSpring(scrollY, { stiffness: 210, damping: 30, mass: .55, restDelta: .1 });
  const motionScroll = useTransform(() => dampedScroll(scrollY.get(), springScroll.get(), layout.get().viewport));
  const position = useTransform(() => storyPosition(scrollY.get(), layout.get()));

  useLayoutEffect(() => {
    if (staticStory) return;
    const timeline = timelineRef.current;
    const stage = stageRef.current;
    if (!timeline || !stage) return;
    const measure = () => {
      const y = window.scrollY;
      layout.set({
        starts: Array.from(timeline.querySelectorAll<HTMLElement>(".story-chapter"), node => node.getBoundingClientRect().top + y),
        viewport: stage.clientHeight || window.innerHeight,
        width: stage.clientWidth || window.innerWidth,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(timeline);
    observer.observe(stage);
    if (timeline.closest(".about-editorial")) observer.observe(timeline.closest(".about-editorial")!);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [staticStory, layout, scenes.length]);

  return <div className={`story-chapters ${staticStory ? "story-sequence--static" : "story-sequence--continuous"}`}>
    {!staticStory && <div className="story-stage-track" aria-hidden="true">
      <div ref={stageRef} className="story-stage">
        {scenes.map((scene, index) => <StoryVisualLayer key={scene.chapter.id} scene={scene} index={index} position={position} scrollY={motionScroll} layout={layout} />)}
        <SharedStoryLogo scenes={scenes} position={position} scrollY={motionScroll} layout={layout} />
        <div className="story-noise" />
      </div>
    </div>}
    <div ref={timelineRef} className="story-timeline">
      {scenes.map((scene, index) => <StoryScene key={scene.chapter.id} scene={scene} index={index} position={position} scrollY={motionScroll} layout={layout} continuous={!staticStory} />)}
    </div>
  </div>;
}

function imageUrls(values: (string | null | undefined)[]) {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value && /^https:\/\//i.test(value))))).slice(0, 4);
}

const INTRO_REST = { opacity: 1, y: 0, filter: "blur(0px)" };
const INTRO_OFFSET = { opacity: 0, y: 18, filter: "blur(5px)" };

// Reveal once, without holding up the rest of the page. On a phone the later
// paragraphs make their entrance when the reader actually reaches them.
function introEntrance(index: number, reducedMotion: boolean | null) {
  return {
    initial: reducedMotion ? false as const : INTRO_OFFSET,
    animate: reducedMotion ? INTRO_REST : undefined,
    whileInView: INTRO_REST,
    viewport: { once: true, amount: .1 },
    transition: {
      duration: reducedMotion ? 0 : .82,
      delay: reducedMotion ? 0 : Math.min(index * .075, .4),
      ease: [0.16, 1, 0.3, 1] as const,
    },
  };
}

export default function About() {
  const { data: intro } = trpc.pages.getBySlug.useQuery({ slug: ABOUT_EDITORIAL_SLUG });
  const customIntro = intro?.content != null && intro.content !== ABOUT_INTRO_CONTENT;
  const { data: posts } = trpc.substack.getRecentPosts.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const { data: videos } = trpc.youtube.getRecentVideos.useQuery(undefined, { staleTime: 5 * 60_000, retry: 1 });
  const reducedMotion = useReducedMotion();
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
      <section className="about-intro">
        {!reducedMotion && <video className="about-intro-video" autoPlay muted loop playsInline preload="none" aria-hidden="true">
          <source src={VIDEO_SRC} type="video/mp4" />
        </video>}
        <div className="about-intro-art" aria-hidden="true">
          <div className="about-intro-art-stage">
            <img className="about-intro-monument" src="/media/about/soviets.png" alt="" decoding="async" />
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
          <a className="story-link story-link--intro" href="#story-substack">Explore RTSG <ArrowDown size={19} /></a>
        </div>
      </section>

      <StorySequence scenes={chapters.map(chapter => ({
        chapter,
        artwork: chapter.id === "substack" ? postArtwork :
          chapter.id === "youtube" ? (videoArtwork.length ? videoArtwork : [YOUTUBE_FALLBACK]) : [],
      }))} />

      <section className="about-closing">
        <h2>Be part of RTSG.</h2>
        <div className="about-closing-links">
          <Link className="story-link" href="/donate">Support RTSG <ArrowRight size={19} /></Link>
          <Link className="story-link" href="/contact">Contact us <ArrowRight size={19} /></Link>
        </div>
      </section>
    </div>
  );
}
