import { Link } from "wouter";
import { ArrowDown, Newspaper, Twitter, Youtube, ExternalLink, MessageCircle, Play } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import HomeSupportPopup from "@/components/HomeSupportPopup";
import { useState, useEffect, useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from "react";
import { trpc } from "@/lib/trpc";
import { scheduleHeroIntro } from "@/lib/heroIntro";
import { observeHomeCardReveals } from "@/lib/homeCardReveal";
import { HOME_PLATFORM_COPY, HOME_DISCORD_COPY, RTSG_SOCIALS } from "@shared/siteIdentity";


export default function Home() {

  const YOUTUBE_FALLBACK_IMAGE = "https://rs.rtsg.org/RTSG%20Black%20And%20White%20Grain%20ith%20colored%20logo.png";
  const LOWER_BACKGROUND_VIDEO = "https://rs.rtsg.org/subtle-white-abstract-fluid-motion-background-2026-01-28-05-08-21-utc.mov";
  const SUBSTACK_URL = RTSG_SOCIALS.substack;
  const DISCORD_INVITE_URL = RTSG_SOCIALS.discord;
  const DISCORD_SHAPE_IMAGE = "https://rs.rtsg.org/24.png";
  const heroVideoRef = useRef<HTMLVideoElement>(null);
  const homeMediaRef = useRef<HTMLDivElement>(null);
  const [heroRevealed, setHeroRevealed] = useState(() => typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [showLowerVideo, setShowLowerVideo] = useState(() => !window.matchMedia("(max-width: 767px), (prefers-reduced-motion: reduce)").matches);
  const [lowerVideoNearViewport, setLowerVideoNearViewport] = useState(false);
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const [discordSectionVisible, setDiscordSectionVisible] = useState(false);
  const [isScrollingUp, setIsScrollingUp] = useState(false);
  const discordSectionRef = useRef<HTMLElement>(null);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      if (Math.abs(currentScrollY - lastScrollYRef.current) > 2) {
        setIsScrollingUp(currentScrollY < lastScrollYRef.current);
      }
      lastScrollYRef.current = currentScrollY;
      heroVideoRef.current?.style.setProperty("--hero-scroll-blur", `${Math.max(0, Math.min(currentScrollY / 100, 5))}px`);
    };

    lastScrollYRef.current = window.scrollY;
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Start the one-second opening once a real video frame is available, not
  // when the page first mounts. Slow or unavailable media must never hide navigation.
  useEffect(() => {
    const video = heroVideoRef.current;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!video || reducedMotion.matches) {
      setHeroRevealed(true);
      return;
    }
    const intro = scheduleHeroIntro(video, () => setHeroRevealed(true));
    const onMotionChange = () => { if (reducedMotion.matches) intro.revealNow(); };
    reducedMotion.addEventListener("change", onMotionChange);
    return () => {
      intro.dispose();
      reducedMotion.removeEventListener("change", onMotionChange);
    };
  }, []);

  useLayoutEffect(() => {
    const media = homeMediaRef.current;
    if (media) return observeHomeCardReveals(media);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px), (prefers-reduced-motion: reduce)");
    const update = () => setShowLowerVideo(!media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const media = homeMediaRef.current;
    if (!showLowerVideo || lowerVideoNearViewport || !media || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setLowerVideoNearViewport(true);
      observer.disconnect();
    });
    observer.observe(media);
    return () => observer.disconnect();
  }, [showLowerVideo, lowerVideoNearViewport]);

  useEffect(() => {
    const section = discordSectionRef.current;
    if (!section) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setDiscordSectionVisible(entry.isIntersecting);
      },
      { threshold: 0.35 }
    );

    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  const { data: latestVideo } = trpc.youtube.getLatestVideo.useQuery(undefined, {
    staleTime: 5 * 60 * 1000, // cache for 5 minutes
    retry: 1,
  });
  const { data: latestSubstackPost, isLoading: substackLoading } = trpc.substack.getLatestPost.useQuery(undefined, {
    staleTime: 10 * 60 * 1000,
    retry: 1,
  });

  const FALLBACK_VIDEO_ID = "-XL6K1gbT-M";

  function getYouTubeEmbedUrl(latestVideo?: { videoId?: string; embedUrl?: string } | null) {
    if (latestVideo?.videoId) {
      return `https://www.youtube.com/embed/${latestVideo.videoId}`;
    }

    if (latestVideo?.embedUrl?.includes("youtube.com/embed/")) {
      return latestVideo.embedUrl;
    }

    return `https://www.youtube.com/embed/${FALLBACK_VIDEO_ID}`;
  }

  function getYouTubeWatchUrl(latestVideo?: { videoId?: string } | null) {
    return `https://youtu.be/${latestVideo?.videoId || FALLBACK_VIDEO_ID}`;
  }

  const scrollToMedia = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const media = homeMediaRef.current;
    if (!media) return;
    event.preventDefault();
    if (window.location.hash !== "#home-media") {
      window.history.pushState(null, "", "#home-media");
    }
    if (event.detail === 0) media.focus({ preventScroll: true });
    media.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "start",
    });
  };

  const handleDiscordTilt = (event: PointerEvent<HTMLAnchorElement>) => {
    if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const card = event.currentTarget;
    const rect = card.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;

    card.style.setProperty("--discord-tilt-x", `${(-y * 8).toFixed(2)}deg`);
    card.style.setProperty("--discord-tilt-y", `${(x * 10).toFixed(2)}deg`);
    card.style.setProperty("--discord-shift-x", `${(x * 16).toFixed(2)}px`);
    card.style.setProperty("--discord-shift-y", `${(y * 14).toFixed(2)}px`);
  };

  const resetDiscordTilt = (event: PointerEvent<HTMLAnchorElement>) => {
    const card = event.currentTarget;
    card.style.setProperty("--discord-tilt-x", "0deg");
    card.style.setProperty("--discord-tilt-y", "0deg");
    card.style.setProperty("--discord-shift-x", "0px");
    card.style.setProperty("--discord-shift-y", "0px");
  };

  return (
    <div className="home-editorial min-h-[80vh] flex flex-col">
      <HomeSupportPopup />
      {/* Hero Section */}
      <div
        className="home-lander"
        data-hero-revealed={heroRevealed}
        onFocusCapture={() => setHeroRevealed(true)}
      >
        <section className="home-hero flex items-center justify-center py-20 relative overflow-hidden">
          {/* Show the raw video first; grade it as the hero typography appears. */}
          <div className="home-hero-backdrop" aria-hidden="true">
            <video
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              ref={heroVideoRef}
              className="home-hero-video"
              aria-hidden="true"
            >
              <source src="https://rs.rtsg.org/rtsg.orgwebbackground2_ac59f027.mp4.mp4" type="video/mp4" />
            </video>
          </div>
          <div className="home-hero-shade" aria-hidden="true" />

          {/* Hero content — above all overlays */}
          <div className="container home-hero-content text-center mx-auto" style={{ position: "relative", zIndex: 2 }}>
            {/* Decorative glow */}
            <div className="home-hero-glow absolute top-1/4 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-primary/5 rounded-full blur-[120px] pointer-events-none" />

            <div className="relative">
              <h1 data-hero-enter="title" className="home-hero-title">
                RTSG
              </h1>

              <p data-hero-enter="motto" className="home-hero-motto">
                Primus Inter Pares
              </p>
            </div>
          </div>
          <a href="#home-media" onClick={scrollToMedia} data-hero-enter="cue" className="home-scroll-cue" aria-label="Explore RTSG media"><ArrowDown size={18} /></a>
        </section>
        <nav className="home-hero-actions" aria-label="Explore RTSG">
          <Link href="/articles" className="home-hero-action home-hero-action--primary"><span data-hero-enter="action">Browse Articles</span></Link>
          <Link href="/about" className="home-hero-action"><span data-hero-enter="action">Learn More</span></Link>
          <Link href="/donate" className="home-hero-action"><span data-hero-enter="action">Support Us</span></Link>
        </nav>
      </div>

      <div id="home-media" ref={homeMediaRef} tabIndex={-1} className="home-lower-ambient">
        {showLowerVideo && lowerVideoNearViewport && <video
          autoPlay
          loop
          muted
          playsInline
          aria-hidden="true"
          className="home-lower-ambient-video animate-video-fade-in"
        >
          <source src={LOWER_BACKGROUND_VIDEO} type="video/quicktime" />
          <source src={LOWER_BACKGROUND_VIDEO} type="video/mp4" />
        </video>}
        <div className="home-lower-ambient-wash" />
        <div className="home-lower-ambient-vignette" />

        {/* Features Grid */}
        <section className="home-platforms relative z-[2] py-20">
          <div className="container max-w-5xl mx-auto">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <a data-home-reveal="platform" href={SUBSTACK_URL} target="_blank" rel="noopener noreferrer" aria-label="Open RTSG Substack">
                <div className="editorial-glass home-platform-card glass-hover rounded-2xl p-6 cursor-pointer hover:bg-white/10 transition-colors">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center mb-4">
                    <Newspaper className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-lg font-semibold text-foreground mb-2">Substack</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {HOME_PLATFORM_COPY[0].description}
                  </p>
                </div>
              </a>

              <a data-home-reveal="platform" href={RTSG_SOCIALS.youtube} target="_blank" rel="noopener noreferrer" aria-label="Open RTSG YouTube channel">
                <div className="editorial-glass home-platform-card glass-hover rounded-2xl p-6 cursor-pointer hover:bg-white/10 transition-colors">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center mb-4">
                    <Youtube className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-lg font-semibold text-foreground mb-2">YouTube</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {HOME_PLATFORM_COPY[1].description}
                  </p>
                </div>
              </a>

              <a data-home-reveal="platform" href={RTSG_SOCIALS.twitter} target="_blank" rel="noopener noreferrer" aria-label="Open RTSG on X">
                <div className="editorial-glass home-platform-card glass-hover rounded-2xl p-6 cursor-pointer hover:bg-white/10 transition-colors">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center mb-4">
                    <Twitter className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-lg font-semibold text-foreground mb-2">X / Twitter</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {HOME_PLATFORM_COPY[2].description}
                  </p>
                </div>
              </a>
            </div>
          </div>
        </section>

        {/* Latest Media Section */}
        <section className="home-latest relative z-[2] pb-12">
          <div className="container max-w-6xl mx-auto grid gap-6 lg:grid-cols-2">
            <div data-home-reveal="media" className="editorial-glass home-media-card rounded-2xl p-8 flex h-full flex-col">
              <div className="flex items-center justify-between gap-5 mb-6">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex shrink-0 items-center justify-center">
                    <Newspaper className="w-4 h-4 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-foreground">Latest Substack Article</h2>
                    {latestSubstackPost?.title && (
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1 max-w-md">
                        {latestSubstackPost.title}
                      </p>
                    )}
                  </div>
                </div>
                <a
                  href={SUBSTACK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="glitch-hover flex shrink-0 items-center gap-1.5 text-xs text-primary hover:underline"
                >
                  View Substack
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {substackLoading ? (
                <div className="flex flex-1 flex-col">
                  <Skeleton className="w-full aspect-video rounded-xl bg-white/5" />
                  <div className="mt-5 space-y-3">
                    <Skeleton className="h-5 w-2/3 rounded bg-white/5" />
                    <Skeleton className="h-4 w-full rounded bg-white/5" />
                    <Skeleton className="h-4 w-5/6 rounded bg-white/5" />
                  </div>
                </div>
              ) : latestSubstackPost ? (
                <a
                  href={latestSubstackPost.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-1 flex-col"
                >
                  <div className="relative w-full aspect-video overflow-hidden rounded-xl border border-white/10 bg-black/35">
                    {latestSubstackPost.imageUrl ? (
                      <img
                        src={latestSubstackPost.imageUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover opacity-82 transition duration-500 group-hover:scale-105 group-hover:opacity-100"
                      />
                    ) : (
                      <div className="grid h-full place-items-center bg-primary/10">
                        <Newspaper className="h-8 w-8 text-primary" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/10 transition-colors group-hover:bg-black/0" />
                  </div>
                  <div className="mt-5 flex min-w-0 flex-1 flex-col">
                    <h3 className="line-clamp-2 text-xl font-bold leading-tight text-foreground transition-colors group-hover:text-primary">
                      {latestSubstackPost.title}
                    </h3>
                    {latestSubstackPost.excerpt && (
                      <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                        {latestSubstackPost.excerpt}
                      </p>
                    )}
                    <div className="mt-auto pt-5 flex items-center gap-3 text-xs text-muted-foreground">
                      {latestSubstackPost.publishedTimeText && <span>Published {latestSubstackPost.publishedTimeText}</span>}
                      <span className="text-primary">Read on Substack</span>
                    </div>
                  </div>
                </a>
              ) : (
                <a
                  href={SUBSTACK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-1 items-center justify-between gap-5 rounded-xl border border-white/10 bg-white/[0.03] p-5 transition-colors hover:bg-white/[0.06]"
                >
                  <div>
                    <p className="text-sm font-semibold text-foreground">Read RTSG on Substack</p>
                    <p className="mt-1 text-xs text-muted-foreground">The latest post will appear here once the feed is available.</p>
                  </div>
                  <ExternalLink className="h-4 w-4 shrink-0 text-primary" />
                </a>
              )}
            </div>

            <div data-home-reveal="media" className="editorial-glass home-media-card rounded-2xl p-8 flex h-full flex-col">
              {/* Section header */}
              <div className="flex items-center justify-between mb-6">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                    <Youtube className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-foreground">Latest Video</h2>
                    {latestVideo?.title && (
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1 max-w-xs">{latestVideo.title}</p>
                    )}
                  </div>
                </div>
                <a
                  href={RTSG_SOCIALS.youtube}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="glitch-hover flex items-center gap-1.5 text-xs text-primary hover:underline"
                >
                  View channel
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {latestVideo ? (
                <div className="flex flex-1 flex-col">
                  <div className="relative w-full rounded-xl overflow-hidden bg-black/40 border border-white/10"
                    style={{ aspectRatio: "16/9" }}>
                    {playingVideoId === latestVideo.videoId ? (
                      <iframe
                        src={`${getYouTubeEmbedUrl(latestVideo)}?autoplay=1&rel=0`}
                        title={latestVideo.title || "RTSG Latest Video"}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                        className="absolute inset-0 size-full border-0"
                      />
                    ) : (
                      <button
                        type="button"
                        aria-label={`Play ${latestVideo.title || "latest RTSG video"}`}
                        onClick={() => setPlayingVideoId(latestVideo.videoId)}
                        className="group absolute inset-0 grid size-full place-items-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                      >
                        <img
                          src={latestVideo.thumbnail || YOUTUBE_FALLBACK_IMAGE}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 size-full object-cover opacity-75 transition-opacity group-hover:opacity-100"
                        />
                        <span className="relative grid size-14 place-items-center rounded-full bg-black/80 text-white transition-colors group-hover:bg-primary">
                          <Play className="size-6 fill-current" aria-hidden="true" />
                        </span>
                      </button>
                    )}
                  </div>
                  <div className="mt-5 flex min-w-0 flex-1 flex-col">
                    <h3 className="line-clamp-2 text-xl font-bold leading-tight text-foreground">
                      {latestVideo.title || "Latest RTSG video"}
                    </h3>
                    <div className="mt-auto pt-5 flex items-center gap-3 text-xs text-muted-foreground">
                      {latestVideo.publishedTimeText && <span>Published {latestVideo.publishedTimeText}</span>}
                      <a
                        href={getYouTubeWatchUrl(latestVideo)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline"
                      >
                        Watch on YouTube
                      </a>
                    </div>
                  </div>
                </div>
              ) : (
                /* No video available — show channel CTA */
                <a
                  href="https://youtu.be/-XL6K1gbT-M"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group relative flex flex-col items-center justify-center gap-4 w-full rounded-xl overflow-hidden border border-white/10 transition-colors cursor-pointer"
                  style={{ aspectRatio: "16/9" }}
                >
                  <img
                    src={YOUTUBE_FALLBACK_IMAGE}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-cover blur-sm scale-100 opacity-40 transition-all duration-500 group-hover:opacity-75 group-hover:scale-110"
                  />

                  <div className="absolute inset-0 bg-black/50 group-hover:bg-black/40 transition-colors" />

                  <div className="relative z-10 w-16 h-16 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center">
                    <Youtube className="w-8 h-8 text-primary" />
                  </div>

                  <div className="relative z-10 text-center">
                    <p className="text-sm font-medium text-white">Watch on YouTube</p>
                    <p className="text-xs text-white/70 mt-1">@RTSG_Main</p>
                  </div>
                </a>
              )}
            </div>
          </div>
        </section>

        <section
          ref={discordSectionRef}
          className={`home-discord-section relative z-[2] pb-28 ${discordSectionVisible ? "is-visible" : ""} ${isScrollingUp ? "is-scrolling-up" : ""}`}
        >
          <div className="container max-w-5xl mx-auto">
            <div className="home-discord-stage">
              <div className="home-discord-shape" aria-hidden="true">
                <img src={DISCORD_SHAPE_IMAGE} alt="" />
              </div>

              <a
                href={DISCORD_INVITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="home-discord-card"
                data-home-reveal="discord"
                onPointerMove={handleDiscordTilt}
                onPointerLeave={resetDiscordTilt}
              >
                <div className="home-discord-card-glow" aria-hidden="true" />
                <div className="home-discord-card-content">
                  <div className="home-discord-icon">
                    <MessageCircle className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-primary/90">
                      Discord
                    </p>
                    <h2 className="mt-3 text-2xl font-bold leading-tight text-foreground sm:text-3xl">
                      Join our Discord
                    </h2>
                    <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                      {HOME_DISCORD_COPY}
                    </p>
                  </div>
                  <div className="home-discord-cta" aria-hidden="true">
                    <ExternalLink className="h-4 w-4" />
                  </div>
                </div>
              </a>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
