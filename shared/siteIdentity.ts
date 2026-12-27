// Public organization identity and the homepage's existing platform copy.
export const RTSG_DESCRIPTION =
  "RTSG is an independent media collective producing documentaries, investigative research, news reporting, and critical analysis of political economy, history, philosophy, and international affairs.";
export const RTSG_TITLE = "RTSG | Independent Media & Analysis";
export const RTSG_SOCIALS = {
  substack: "https://www.media.rtsg.org",
  youtube: "https://www.youtube.com/@RTSG_Main",
  twitter: "https://x.com/RTSG_Main",
  patreon: "https://www.patreon.com/RTSG_Main",
  discord: "https://discord.gg/qhaW8GSCcA",
} as const;
export const HOME_PLATFORM_COPY = [
  { name: "Substack", href: RTSG_SOCIALS.substack, description: "Read RTSG essays, articles, and longer-form writing on the frontier of human thought." },
  { name: "YouTube", href: RTSG_SOCIALS.youtube, description: "Watch RTSG videos, analysis, and visual explorations of emerging ideas and theories." },
  { name: "X / Twitter", href: RTSG_SOCIALS.twitter, description: "Follow RTSG for updates, discourse, and short-form thoughts from the wider project." },
] as const;
export const HOME_DISCORD_COPY = "Join the RTSG community on Discord for updates, discussion, article drops, and debates.";
