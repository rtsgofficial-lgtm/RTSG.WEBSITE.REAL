import type { Express, Request } from "express";
import {
  getArticleById,
  getArticles,
  getNewsArticleById,
  getFeaturedNewsArticle,
  getBreakingNewsArticle,
  getNewsSitemapEntries,
  getNewsArticles,
  getPageBySlug,
  getPdfResources,
  isUnderConstruction,
} from "../db";
import { ENV } from "./env";
import { createNewsArticlePath } from "@shared/newsSlugs";
import { resolveNewsPlacements } from "@shared/newsPlacements";
import {
  getNewsCategoryBySlug,
  NEWS_CATEGORIES,
  NEWS_CATEGORY_SLUGS,
} from "@shared/newsCategories";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import superjson from "superjson";
import NewsArticleView from "../../client/src/components/NewsArticleView";
import { publicNewsArticle, safeNewsUrl, sanitizeNewsHtml } from "./newsHtml";
import { ABOUT_EDITORIAL_SLUG, ABOUT_INTRO_TITLE } from "@shared/aboutIntro";
import { RTSG_DESCRIPTION, RTSG_TITLE, RTSG_SOCIALS } from "@shared/siteIdentity";
import { aboutHtml, homeHtml, communityArticlesHtml, resourcesHtml, libraryHtml, publicPageHtml, link } from "./siteHtml";

const SITE_NAME = "RTSG";
const NEWS_NAME = "RTSG News";
const NEWS_ORIGIN = "https://news.rtsg.org";
const NEWS_DESCRIPTION =
  "Independent news, analysis, and commentary from RTSG covering international affairs, economics, and US politics.";
const NEWS_WINDOW = 48 * 60 * 60 * 1000;
const publisherFooter =
  '<footer aria-label="Publisher information"><nav><a href="https://rtsg.org/about">About RTSG</a> · <a href="https://rtsg.org/contact">Contact</a></nav></footer>';
const DEFAULT_TITLE = RTSG_TITLE;
const DEFAULT_DESCRIPTION = RTSG_DESCRIPTION;
const INDEX_ROBOTS = "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1";
const DEFAULT_IMAGE = "https://rs.rtsg.org/RTSG%20Logo.png";

type PageMeta = {
  title: string;
  description: string;
  canonicalUrl: string;
  imageUrl: string;
  imageAlt: string;
  type: "website" | "article";
  robots?: string;
  publishedTime?: Date | string | null;
  modifiedTime?: Date | string | null;
  author?: string | null;
  siteName?: string;
  jsonLd?: Record<string, unknown>;
  body?: string;
  bootstrap?: Record<string, unknown>;
  publicBootstrap?: Record<string, unknown>;
  status?: number;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeXml(value: string) {
  return escapeHtml(value).replace(/'/g, "&apos;");
}

function decodeCommonEntities(value: string) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&rsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"');
}

function textFromHtml(html: string) {
  return decodeCommonEntities(
    html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

function isNewsHost(hostname: string) {
  return hostname.toLowerCase() === "news.rtsg.org";
}

function getRequestOrigin(req?: Request) {
  if (!req) return ENV.siteUrl;

  const host = (req.get("host") ?? "").toLowerCase();
  const trustedHosts = new Set(["rtsg.org", "www.rtsg.org", "news.rtsg.org"]);
  if (trustedHosts.has(host)) return `https://${host}`;
  if (!ENV.isProduction && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
    return `http://${host}`;
  }
  // Never echo arbitrary Host or forwarded protocol headers into canonical
  // links or cacheable structured data.
  return new URL(ENV.siteUrl).origin;
}

function absoluteUrl(value: string, origin = ENV.siteUrl) {
  try {
    return new URL(value, origin).toString();
  } catch {
    return origin;
  }
}

function canonicalForPath(pathname: string, origin = ENV.siteUrl) {
  const normalizedPath = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  return absoluteUrl(normalizedPath, origin);
}

function organizationId() {
  return canonicalForPath("/") + "#organization";
}

function organizationSchema() {
  return {
    "@type": "Organization",
    "@id": organizationId(),
    name: SITE_NAME,
    url: canonicalForPath("/"),
    description: DEFAULT_DESCRIPTION,
    logo: { "@type": "ImageObject", url: DEFAULT_IMAGE },
    sameAs: [RTSG_SOCIALS.youtube, RTSG_SOCIALS.substack, RTSG_SOCIALS.twitter, RTSG_SOCIALS.patreon],
  };
}

function newsOrganizationSchema() {
  return {
    "@type": "NewsMediaOrganization",
    "@id": NEWS_ORIGIN + "/#organization",
    name: NEWS_NAME,
    url: NEWS_ORIGIN + "/",
    logo: { "@type": "ImageObject", url: DEFAULT_IMAGE },
    sameAs: ["https://x.com/RTSG_News"],
    parentOrganization: { "@id": organizationId() },
  };
}

function homeStructuredData() {
  const url = canonicalForPath("/");
  return {
    "@context": "https://schema.org",
    "@graph": [
      organizationSchema(),
      {
        "@type": "WebSite",
        "@id": url + "#website",
        url,
        name: SITE_NAME,
        description: DEFAULT_DESCRIPTION,
        inLanguage: "en",
        publisher: { "@id": organizationId() },
      },
    ],
  };
}

function toIsoDate(value: Date | string | null | undefined) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

async function getArticlePageMeta(pathname: string): Promise<PageMeta | null> {
  const match = pathname.match(/^\/articles\/(\d+)(?:\/[^/]+)?\/?$/);
  if (!match) return null;

  const articleId = Number(match[1]);
  if (!Number.isFinite(articleId)) return null;

  const article = await getArticleById(articleId);
  const canonicalUrl = canonicalForPath(`/articles/${articleId}`);

  if (!article || !article.isPublished) {
    return {
      title: "Article not found | RTSG",
      description: "This RTSG article is unavailable or has been removed.",
      canonicalUrl,
      imageUrl: DEFAULT_IMAGE,
      imageAlt: SITE_NAME,
      type: "website",
      robots: "noindex, nofollow",
      status: 404,
    };
  }

  const description = truncate(
    (article.excerpt && article.excerpt.trim()) ||
      textFromHtml(article.content) ||
      DEFAULT_DESCRIPTION,
    180
  );

  return {
    title: `${article.title} | RTSG`,
    description,
    canonicalUrl,
    imageUrl: article.coverImageUrl
      ? absoluteUrl(article.coverImageUrl)
      : DEFAULT_IMAGE,
    imageAlt: article.title,
    type: "article",
    robots:
      "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",
    publishedTime: article.createdAt,
    modifiedTime: article.editedAt ?? article.updatedAt,
    author: article.authorName,
    body: publicPageHtml(`<p>${link("Back to Articles", "/articles")}</p><article><h1>${escapeHtml(article.title)}</h1><p>${escapeHtml(article.authorName || "Anonymous")}</p>${sanitizeNewsHtml(article.content)}</article>`),
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: article.title,
      description,
      url: canonicalUrl,
      mainEntityOfPage: canonicalUrl,
      datePublished: toIsoDate(article.createdAt),
      dateModified: toIsoDate(article.editedAt ?? article.updatedAt),
      ...(safeNewsUrl(article.coverImageUrl, true) && { image: absoluteUrl(article.coverImageUrl!) }),
      author: { "@type": "Person", name: article.authorName || "Anonymous" },
      publisher: { "@id": organizationId(), name: SITE_NAME, "@type": "Organization" },
    },
  };
}

function newsUrl(article: { id: number; title: string }) {
  return canonicalForPath(
    createNewsArticlePath(article, { subdomain: true }),
    NEWS_ORIGIN
  );
}

function newsPublicationDate(article: {
  publishedAt?: Date | string | null;
  createdAt: Date | string;
}) {
  return toIsoDate(article.publishedAt) ?? toIsoDate(article.createdAt);
}

function newsModifiedDate(article: {
  publishedAt?: Date | string | null;
  createdAt: Date | string;
  editedAt?: Date | string | null;
}) {
  const published = newsPublicationDate(article);
  const edited = toIsoDate(article.editedAt);
  return edited && (!published || edited > published) ? edited : published;
}

function jsonForHtml(value: unknown) {
  // JSON is embedded in a script element. Prevent arbitrary content closing that element.
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

type NewsArticle = NonNullable<Awaited<ReturnType<typeof getNewsArticleById>>>;

function articleStructuredData(
  article: NewsArticle,
  canonicalUrl: string,
  description: string
) {
  const name = article.authorName?.trim() || SITE_NAME;
  const authorUrl = safeNewsUrl(article.authorXUrl, true);
  const image = safeNewsUrl(article.coverImageUrl, true);
  return {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl },
    url: canonicalUrl,
    headline: article.title,
    description,
    inLanguage: "en",
    articleSection: article.category,
    keywords: article.tags.join(", "),
    datePublished: newsPublicationDate(article),
    dateModified: newsModifiedDate(article),
    ...(image && { image: [absoluteUrl(image, NEWS_ORIGIN)] }),
    author: {
      "@type":
        name === "RTSG" || name === NEWS_NAME ? "Organization" : "Person",
      name,
      ...(authorUrl && { url: absoluteUrl(authorUrl, NEWS_ORIGIN) }),
    },
    publisher: newsOrganizationSchema(),
  };
}

async function getNewsArticlePageMeta(
  pathname: string,
  options: { subdomain?: boolean; origin?: string } = {}
): Promise<PageMeta | null> {
  const match = pathname.match(
    options.subdomain
      ? /^\/articles\/(\d+)(?:\/[^/]+)?\/?$/
      : /^\/news\/articles\/(\d+)(?:\/[^/]+)?\/?$/
  );
  if (!match) return null;
  const articleId = Number(match[1]);
  const article =
    Number.isSafeInteger(articleId) && articleId > 0
      ? await getNewsArticleById(articleId)
      : undefined;

  if (!article || !article.isPublished || article.status !== "published") {
    return {
      title: "News article not found | RTSG News",
      description: "This RTSG News article is unavailable or has been removed.",
      canonicalUrl: canonicalForPath(pathname, options.origin),
      imageUrl: DEFAULT_IMAGE,
      imageAlt: SITE_NAME,
      type: "website",
      robots: "noindex, nofollow",
      siteName: NEWS_NAME,
      status: 404,
      body:
        '<main><h1>News article not found</h1><a href="' +
        NEWS_ORIGIN +
        '/">Back to RTSG News</a></main>',
    };
  }

  const canonicalUrl = newsUrl(article);
  const safeArticle = publicNewsArticle(article);
  const description = truncate(
    article.subtitle?.trim() ||
      article.excerpt?.trim() ||
      textFromHtml(safeArticle.content) ||
      NEWS_DESCRIPTION,
    180
  );

  return {
    title: `${article.title} | RTSG News`,
    description,
    canonicalUrl,
    imageUrl: safeArticle.coverImageUrl
      ? absoluteUrl(safeArticle.coverImageUrl, NEWS_ORIGIN)
      : DEFAULT_IMAGE,
    imageAlt: article.title,
    type: "article",
    siteName: NEWS_NAME,
    robots:
      "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",
    publishedTime: newsPublicationDate(article),
    modifiedTime: newsModifiedDate(article),
    author: article.authorName,
    jsonLd: articleStructuredData(article, canonicalUrl, description),
    bootstrap: { kind: "article", id: article.id, article: safeArticle },
    body:
      renderToStaticMarkup(
        createElement(NewsArticleView, {
          article: safeArticle,
          backHref: options.subdomain ? "/" : "/news",
        })
      ) + publisherFooter,
  };
}

// Lists need card fields, not dozens of full article bodies, in initial HTML.
function newsCard(article: NewsArticle) {
  return {
    id: article.id,
    title: article.title,
    subtitle: article.subtitle,
    excerpt: article.excerpt,
    coverImageUrl: safeNewsUrl(article.coverImageUrl, true) ?? null,
    category: article.category,
    tags: article.tags,
    status: article.status,
    authorName: article.authorName,
    createdAt: article.createdAt,
    publishedAt: article.publishedAt,
    commentCount: article.commentCount ?? null,
  };
}

async function getNewsListingMeta(
  pathname: string,
  subdomain: boolean
): Promise<PageMeta | null> {
  const base = subdomain ? "" : "/news";
  const path = pathname.replace(/\/+$/, "") || "/";
  const home = subdomain ? path === "/" : path === base;
  const slug = subdomain
    ? path.slice(1)
    : path.startsWith(base + "/")
      ? path.slice(base.length + 1)
      : "";
  const category = getNewsCategoryBySlug(slug);
  const privatePage = slug === "search" || slug === "preview";
  if (!home && !category && !privatePage) return null;

  const title = category
    ? `${category} | RTSG News`
    : privatePage
      ? `${slug === "search" ? "Search" : "Preview"} | RTSG News`
      : NEWS_NAME;
  const meta: PageMeta = {
    title,
    description: category
      ? `Latest RTSG News stories filed under ${category}.`
      : NEWS_DESCRIPTION,
    canonicalUrl: canonicalForPath(home ? "/" : "/" + slug, NEWS_ORIGIN),
    imageUrl: DEFAULT_IMAGE,
    imageAlt: NEWS_NAME,
    type: "website",
    siteName: NEWS_NAME,
    robots: privatePage
      ? "noindex, follow"
      : "index, follow, max-image-preview:large",
  };
  if (privatePage) return meta;

  const articles = await getNewsArticles({
    limit: category ? 30 : 9,
    category,
  });
  const [explicitFeatured, explicitBreaking] = home
    ? await Promise.all([getFeaturedNewsArticle(), getBreakingNewsArticle()])
    : [undefined, undefined];
  const { breaking, featured } = home
    ? resolveNewsPlacements(articles, explicitBreaking, explicitFeatured)
    : { breaking: null, featured: null };
  meta.bootstrap = {
    kind: "listing",
    category,
    articles: articles.map(newsCard),
    // Seed explicit picks; the browser resolves the same automatic fallbacks.
    ...(home && {
      featured: explicitFeatured ? newsCard(explicitFeatured) : null,
      breaking: explicitBreaking ? newsCard(explicitBreaking) : null,
    }),
  };

  const entries = Array.from(new Map(
    [breaking, featured, ...articles].filter((article): article is NewsArticle => article != null)
      .map(article => [article.id, article])
  ).values());
  const categoryLinks = NEWS_CATEGORIES.map(
    name =>
      `<a href="${base}/${NEWS_CATEGORY_SLUGS[name]}">${escapeHtml(name)}</a>`
  ).join(" ");
  const articleLinks = entries
    .map(article => {
      const date = newsPublicationDate(article);
      const placementLabel = article.id === breaking?.id && article.id === featured?.id ? "Breaking · Featured" : article.id === breaking?.id ? "Breaking" : article.id === featured?.id ? "Featured" : "";
      return `<article class="border-b border-[#3b0b16] py-6">${placementLabel ? `<p class="text-xs uppercase font-bold">${placementLabel}</p>` : ""}<h2 class="font-serif text-3xl font-black"><a href="${escapeHtml(createNewsArticlePath(article, { subdomain }))}">${escapeHtml(article.title)}</a></h2>${article.subtitle || article.excerpt ? `<p>${escapeHtml(article.subtitle || article.excerpt || "")}</p>` : ""}<p>${escapeHtml(article.authorName || SITE_NAME)}${date ? ` · <time datetime="${date}">${date.slice(0, 10)}</time>` : ""}${article.commentCount == null ? "" : ` · ${article.commentCount} ${article.commentCount === 1 ? "comment" : "comments"}`}</p></article>`;
    })
    .join("");
  meta.body = `<main class="min-h-screen bg-[#050506] text-[#f6f1ea] mx-auto px-6 py-10"><h1 class="font-serif text-5xl font-black">${escapeHtml(category || NEWS_NAME)}</h1><nav class="flex flex-wrap gap-4 py-4"><a href="${base || "/"}">RTSG News</a> ${categoryLinks}</nav>${articleLinks}</main>${publisherFooter}`;
  if (home)
    meta.jsonLd = {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: NEWS_NAME,
      url: NEWS_ORIGIN + "/",
      inLanguage: "en",
      publisher: newsOrganizationSchema(),
    };
  return meta;
}

// The construction router intentionally gates these pages for non-admin visitors.
// Never emit their HTML content during maintenance, even for crawler requests.
function gatedByConstruction(path: string) {
  return path === "/" || path === "/about" || path === "/contact" ||
    path === "/articles" || /^\/articles\/\d+(?:\/[^/]+)?$/.test(path);
}

async function getPageMeta(
  pathname: string,
  options: { hostname?: string; origin?: string } = {}
): Promise<PageMeta> {
  pathname = pathname.replace(/\/+$/, "") || "/";
  const subdomain = isNewsHost(options.hostname ?? "");
  const newsArticleMeta = await getNewsArticlePageMeta(pathname, {
    subdomain,
    origin: subdomain ? NEWS_ORIGIN : ENV.siteUrl,
  });
  if (newsArticleMeta) return newsArticleMeta;
  const newsListingMeta = await getNewsListingMeta(pathname, subdomain);
  if (newsListingMeta) return newsListingMeta;

  // Both www and alternate deployment hostnames point to the public canonical.
  const baseMeta: PageMeta = {
    title: subdomain ? NEWS_NAME : DEFAULT_TITLE,
    description: subdomain ? NEWS_DESCRIPTION : DEFAULT_DESCRIPTION,
    canonicalUrl: canonicalForPath(pathname, subdomain ? NEWS_ORIGIN : ENV.siteUrl),
    imageUrl: DEFAULT_IMAGE,
    imageAlt: SITE_NAME,
    type: "website",
    robots: INDEX_ROBOTS,
  };
  const privatePath = /^\/(?:admin|login|forgot-password|reset-password|profile|users|404)(?:\/|$)/.test(pathname)
    || /^\/articles\/(?:new|\d+\/edit)$/.test(pathname)
    || pathname === "/resources/pdf" || /^\/donate\/(?:success|cancel)$/.test(pathname);

  if (pathname === "/archive" || pathname.startsWith("/archive/")) {
    return {
      ...baseMeta,
      title: "Restricted Research Archive | RTSG",
      description: "RTSG restricted research repository.",
      robots: "noindex, nofollow, noarchive",
    };
  }
  if (privatePath) return { ...baseMeta, robots: "noindex, nofollow" };
  if (subdomain) return { ...baseMeta, status: 404, robots: "noindex, nofollow", title: "Page not found | RTSG News" };

  if (gatedByConstruction(pathname) && await isUnderConstruction()) {
    return {
      ...baseMeta,
      title: "Under Construction | RTSG",
      description: "RTSG will be available soon. Check back later.",
      status: 503,
      body: publicPageHtml("<h1>Under Construction</h1><p>We're building something great. RTSG will be available soon. Check back later.</p>"),
      publicBootstrap: { constructionMode: true },
    };
  }

  if (pathname === "/") {
    return {
      ...baseMeta,
      body: homeHtml(),
      jsonLd: homeStructuredData(),
      publicBootstrap: { constructionMode: false },
    };
  }
  if (pathname === "/about") {
    const intro = await getPageBySlug(ABOUT_EDITORIAL_SLUG);
    const title = intro?.title ?? ABOUT_INTRO_TITLE;
    return {
      ...baseMeta,
      title: title === ABOUT_INTRO_TITLE ? "About RTSG | Independent Media Collective" : `${title} | RTSG`,
      description: DEFAULT_DESCRIPTION,
      body: aboutHtml(intro),
      publicBootstrap: { constructionMode: false, aboutIntro: intro ? { title: intro.title, content: intro.content } : null },
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "AboutPage",
        name: title,
        url: baseMeta.canonicalUrl,
        description: DEFAULT_DESCRIPTION,
        inLanguage: "en",
        mainEntity: organizationSchema(),
        isPartOf: { "@id": canonicalForPath("/") + "#website" },
      },
    };
  }
  if (pathname === "/articles") {
    const articles = await getArticles(50);
    return {
      ...baseMeta,
      title: "Articles | RTSG",
      description: "Read the latest RTSG essays, articles, and discussions.",
      body: communityArticlesHtml(articles),
      publicBootstrap: { constructionMode: false },
    };
  }
  const articleMeta = await getArticlePageMeta(pathname);
  if (articleMeta) return { ...articleMeta, publicBootstrap: { constructionMode: false } };

  if (pathname === "/resources") {
    const [page, pdfs] = await Promise.all([getPageBySlug("resources"), getPdfResources()]);
    return {
      ...baseMeta,
      title: "Resources | RTSG",
      description: "Browse RTSG sources, research materials, and reference documents.",
      body: resourcesHtml(page?.content || "", pdfs),
    };
  }
  if (pathname === "/library") {
    return {
      ...baseMeta,
      title: "Books | RTSG",
      description: "A collection of tomes by RTSG.",
      body: libraryHtml(),
    };
  }
  if (pathname === "/contact") {
    return {
      ...baseMeta,
      title: "Contact | RTSG",
      description: "Contact the RTSG independent media collective.",
      body: publicPageHtml("<h1>Contact Us</h1><p>Have a question or feedback? Send us a message and we'll respond as soon as possible.</p>"),
      publicBootstrap: { constructionMode: false },
    };
  }
  // Other known public interactive routes keep their existing React experiences.
  const otherPageTitles: Record<string, string> = {
    "/shop": "Shop", "/donate": "Support RTSG", "/globe": "World",
    "/minecraft": "Minecraft", "/rules": "Community Rules",
  };
  const otherTitle = otherPageTitles[pathname] || (/^\/shop\/[^/]+$/.test(pathname) ? "Shop" : undefined);
  if (otherTitle) return { ...baseMeta, title: `${otherTitle} | RTSG` };
  return { ...baseMeta, title: "Page not found | RTSG", status: 404, robots: "noindex, nofollow" };
}

function buildMetaTags(meta: PageMeta) {
  const publishedTime = toIsoDate(meta.publishedTime);
  const modifiedTime = toIsoDate(meta.modifiedTime);
  const author = meta.author?.trim();

  const tags = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    `<meta name="robots" content="${escapeHtml(meta.robots ?? "index, follow")}" />`,
    `<link rel="canonical" href="${escapeHtml(meta.canonicalUrl)}" />`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:image" content="${escapeHtml(meta.imageUrl)}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(meta.imageAlt)}" />`,
    `<meta property="og:url" content="${escapeHtml(meta.canonicalUrl)}" />`,
    `<meta property="og:type" content="${meta.type}" />`,
    `<meta property="og:site_name" content="${escapeHtml(meta.siteName || SITE_NAME)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(meta.imageUrl)}" />`,
  ];

  if (publishedTime)
    tags.push(
      `<meta property="article:published_time" content="${publishedTime}" />`
    );
  if (modifiedTime)
    tags.push(
      `<meta property="article:modified_time" content="${modifiedTime}" />`
    );
  if (author)
    tags.push(
      `<meta property="article:author" content="${escapeHtml(author)}" />`
    );

  if (meta.jsonLd)
    tags.push(
      `<script type="application/ld+json" id="rtsg-seo-jsonld">${jsonForHtml(meta.jsonLd)}</script>`
    );
  return tags.join("\n    ");
}

export async function renderSeoPage(
  html: string,
  originalUrl: string,
  req?: Request
) {
  const origin = getRequestOrigin(req);
  const parsedUrl = new URL(originalUrl, origin);
  const requestUrl = parsedUrl.origin === origin ? parsedUrl : new URL("/", origin);
  const meta = await getPageMeta(requestUrl.pathname, {
    hostname: requestUrl.hostname,
    origin,
  });
  const withoutExistingSeo = html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, "")
    .replace(
      /\s*<meta\s+(?:name|property)="(?:description|robots|og:title|og:description|og:image|og:image:alt|og:url|og:type|og:site_name|twitter:card|twitter:title|twitter:description|twitter:image|article:published_time|article:modified_time|article:author)"[^>]*>\s*/gi,
      ""
    )
    .replace(/\s*<link\s+rel="canonical"[^>]*>\s*/gi, "");

  let page = withoutExistingSeo.replace(
    "</head>",
    () => `    ${buildMetaTags(meta)}\n  </head>`
  );
  if (meta.body) {
    page = page.replace(
      /<div id="root"><\/div>/i,
      () => `<div id="root">${meta.body}</div>`
    );
  }
  if (meta.bootstrap) {
    page = page.replace(
      "</head>",
      () =>
        `<script type="application/json" id="rtsg-news-bootstrap">${jsonForHtml(superjson.serialize(meta.bootstrap))}</script>\n</head>`
    );
  }
  if (meta.publicBootstrap) {
    page = page.replace(
      "</head>",
      () => `<script type="application/json" id="rtsg-public-bootstrap">${jsonForHtml(superjson.serialize(meta.publicBootstrap))}</script>\n</head>`
    );
  }
  return { html: page, status: meta.status ?? 200 };
}

// Keep the existing helper available to callers that only need HTML.
export async function injectSeoMetadata(
  html: string,
  originalUrl: string,
  req?: Request
) {
  return (await renderSeoPage(html, originalUrl, req)).html;
}

function sitemapXml(entries: string[], news = false) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${news ? ' xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"' : ""}>
${entries.join("\n")}
</urlset>
`;
}

function sitemapEntry(url: string, lastmod?: string) {
  return `  <url><loc>${escapeXml(url)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`;
}

export function buildNewsSitemap(
  articles: Pick<
    NewsArticle,
    "id" | "title" | "createdAt" | "publishedAt" | "isPublished" | "status"
  >[],
  now = new Date()
) {
  const recent = articles
    .filter(article => {
      if (article.status !== "published" || !article.isPublished) return false;
      const date = newsPublicationDate(article);
      if (!date) return false;
      const time = Date.parse(date);
      return time >= now.getTime() - NEWS_WINDOW && time <= now.getTime();
    })
    .sort((a, b) =>
      (newsPublicationDate(b) || "").localeCompare(newsPublicationDate(a) || "")
    )
    .slice(0, 1000);

  return sitemapXml(
    recent.map(
      article => `  <url>
    <loc>${escapeXml(newsUrl(article))}</loc>
    <news:news>
      <news:publication><news:name>${NEWS_NAME}</news:name><news:language>en</news:language></news:publication>
      <news:publication_date>${newsPublicationDate(article)}</news:publication_date>
      <news:title>${escapeXml(article.title)}</news:title>
    </news:news>
  </url>`
    ),
    true
  );
}

export function registerSeoRoutes(app: Express) {
  app.get("/robots.txt", (req, res) => {
    const newsHost = isNewsHost(req.hostname);
    const origin = newsHost ? NEWS_ORIGIN : ENV.siteUrl;
    res
      .type("text/plain")
      .send(
        [
          "User-agent: *",
          "Allow: /",
          "Disallow: /api/",
          // Public React queries use a batched tRPC URL. Google must be able
          // to render real content; all private procedures still require auth.
          "Allow: /api/trpc/",
          "Disallow: /admin",
          "Disallow: /archive",
          "Disallow: /login",
          "Disallow: /forgot-password",
          "Disallow: /reset-password",
          "Disallow: /resources/pdf",
          "Disallow: /profile",
          "Disallow: /articles/new",
          "Disallow: /articles/*/edit",
          "",
          `Sitemap: ${origin}/sitemap.xml`,
          ...(newsHost ? [`Sitemap: ${NEWS_ORIGIN}/news-sitemap.xml`] : []),
          "",
        ].join("\n")
      );
  });

  app.get("/sitemap.xml", async (req, res, next) => {
    try {
      const newsHost = isNewsHost(req.hostname);
      if (newsHost) {
        const newsArticles = await getNewsSitemapEntries();
        const entries = [
          sitemapEntry(NEWS_ORIGIN + "/"),
          ...NEWS_CATEGORIES.map(category =>
            sitemapEntry(NEWS_ORIGIN + "/" + NEWS_CATEGORY_SLUGS[category])
          ),
          ...newsArticles.map(article =>
            sitemapEntry(newsUrl(article), newsModifiedDate(article))
          ),
        ];
        res.type("application/xml").send(sitemapXml(entries));
      } else {
        const maintenance = await isUnderConstruction();
        const articles = maintenance ? [] : await getArticles(1000);
        const publicPaths = maintenance ? ["/resources", "/library"] : ["/", "/articles", "/resources", "/library", "/about", "/contact"];
        const entries = [
          ...publicPaths.map(path =>
            sitemapEntry(canonicalForPath(path))
          ),
          ...articles.map(article =>
            sitemapEntry(
              canonicalForPath(`/articles/${article.id}`),
              toIsoDate(article.updatedAt ?? article.createdAt)
            )
          ),
        ];
        res.type("application/xml").send(sitemapXml(entries));
      }
    } catch (error) {
      next(error);
    }
  });

  app.get("/news-sitemap.xml", async (_req, res, next) => {
    try {
      const now = new Date();
      const articles = await getNewsSitemapEntries({
        since: new Date(now.getTime() - NEWS_WINDOW),
        until: now,
      });
      res
        .set("Cache-Control", "public, max-age=60")
        .type("application/xml")
        .send(buildNewsSitemap(articles, now));
    } catch (error) {
      next(error);
    }
  });
}
