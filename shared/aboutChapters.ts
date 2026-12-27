import { RTSG_SOCIALS } from "./siteIdentity";
// Shared editorial chapters: the animated About page and its initial HTML use the same content.
export type Chapter = {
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

export const ABOUT_CHAPTERS: Chapter[] = [
  {
    id: "substack", name: "Substack", heading: "Ideas in writing.",
    description: "Long-form essays, investigations, and analysis on history, economics, politics, and the ideas shaping our world.",
    href: RTSG_SOCIALS.substack, action: "Read on Substack", kind: "brand",
  },
  {
    id: "youtube", name: "YouTube", heading: "Beyond the headlines.",
    description: "Watch RTSG Media’s documentaries, video essays, and in-depth explorations of history, political economy, and contemporary issues.",
    href: RTSG_SOCIALS.youtube, action: "Explore the channel", kind: "brand", align: "right",
  },
  {
    id: "twitter", name: "X / Twitter", heading: "Join the conversation.",
    description: "Follow our latest updates, commentary, and ongoing conversations as events unfold.",
    href: RTSG_SOCIALS.twitter, action: "Follow @RTSG_Main", kind: "photo",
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
    href: RTSG_SOCIALS.discord, action: "Join our Discord", kind: "photo", align: "right",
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
    href: RTSG_SOCIALS.patreon, action: "Support on Patreon", kind: "brand", align: "right",
  },
  {
    id: "shop", name: "Shop", heading: "Take RTSG with you.",
    description: "Explore the official RTSG shop, including our embroidered cap.",
    href: "/shop", action: "Visit the shop", kind: "shop",
  },
];
