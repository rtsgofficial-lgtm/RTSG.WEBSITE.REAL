import { marked } from "marked";
import { ABOUT_CHAPTERS } from "@shared/aboutChapters";
import {
  ABOUT_INTRO_CONTENT, ABOUT_INTRO_MOTTO, ABOUT_INTRO_PARAGRAPHS,
  ABOUT_INTRO_STATEMENT, ABOUT_INTRO_TITLE,
} from "@shared/aboutIntro";
import { HOME_DISCORD_COPY, HOME_PLATFORM_COPY, RTSG_SOCIALS } from "@shared/siteIdentity";
import { libraryBooks } from "@shared/libraryBooks";
import { escapeHtml, safeNewsUrl, sanitizeNewsHtml } from "./newsHtml";

export const PUBLIC_NAV = [
  ["Home", "/"], ["Articles", "/articles"], ["About", "/about"],
  ["Contact", "/contact"], ["Resources", "/resources"],
  ["News", "https://news.rtsg.org/"], ["World", "/globe"],
  ["Shop", "/shop"], ["Donate", "/donate"],
] as const;

export function link(label: string, href: string) {
  return `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

export function markdownHtml(markdown: string) {
  // Marked is also used by the existing frontend's Markdown library. Filter
  // the generated markup before sending it directly in an HTML response.
  return sanitizeNewsHtml(marked.parse(markdown, { async: false }) as string);
}

export function publicPageHtml(content: string) {
  // Progressive enhancement: identical initial document for all visitors.
  // React replaces it on mount. Without script it remains usable and readable.
  return `<main class="rtsg-initial-page"><nav aria-label="RTSG navigation">${PUBLIC_NAV.map(([name, href]) => link(name, href)).join(" · ")}</nav>${content}</main>`;
}

export function homeHtml() {
  return publicPageHtml(
    `<header><h1>RTSG</h1><p>${escapeHtml(ABOUT_INTRO_MOTTO)}</p><nav aria-label="Explore RTSG">${link("Browse Articles", "/articles")} · ${link("Learn More", "/about")} · ${link("Support Us", "/donate")}</nav></header>` +
    `<section>${HOME_PLATFORM_COPY.map(platform =>
      `<article><h2>${link(platform.name, platform.href)}</h2><p>${escapeHtml(platform.description)}</p></article>`
    ).join("")}</section>` +
    `<section><h2>Latest Substack Article</h2><p>${link("View Substack", RTSG_SOCIALS.substack)}</p><h2>Latest Video</h2><p>${link("View channel", RTSG_SOCIALS.youtube)}</p></section>` +
    `<section><h2>${link("Join our Discord", RTSG_SOCIALS.discord)}</h2><p>${escapeHtml(HOME_DISCORD_COPY)}</p></section>`
  );
}

export function aboutHtml(intro?: { title: string; content: string | null } | null) {
  const custom = intro?.content != null && intro.content !== ABOUT_INTRO_CONTENT;
  return publicPageHtml(
    `<header><h1>${escapeHtml(intro?.title ?? ABOUT_INTRO_TITLE)}</h1></header>` +
    (custom ? markdownHtml(intro.content!) :
      `<p>${escapeHtml(ABOUT_INTRO_MOTTO)}</p><p><strong>${escapeHtml(ABOUT_INTRO_STATEMENT)}</strong></p>` +
      ABOUT_INTRO_PARAGRAPHS.map(p => `<p>${escapeHtml(p)}</p>`).join("")) +
    ABOUT_CHAPTERS.map(chapter =>
      `<section id="story-${chapter.id}"><h2>${escapeHtml(chapter.name)}</h2><h3>${escapeHtml(chapter.heading)}</h3><p>${escapeHtml(chapter.description)}</p><p>${link(chapter.action, chapter.href)}</p></section>`
    ).join("") +
    `<section><h2>Be part of RTSG.</h2><p>${link("Support RTSG", "/donate")} · ${link("Contact us", "/contact")}</p></section>`
  );
}

export function communityArticlesHtml(articles: { id: number; title: string; excerpt: string | null; authorName?: string | null }[]) {
  return publicPageHtml(`<h1>Articles</h1><p>Community submissions</p>` +
    articles.map(article => `<article><h2>${link(article.title, `/articles/${article.id}`)}</h2>${article.excerpt ? `<p>${escapeHtml(article.excerpt)}</p>` : ""}<p>${escapeHtml(article.authorName || "Anonymous")}</p></article>`).join(""));
}

export function resourcesHtml(pageContent: string, pdfs: { title: string; pdfUrl: string }[]) {
  const content = pageContent.replace(/^\s*# Resources\s*(?:\r?\n|$)/i, "").trim();
  return publicPageHtml(`<h1>Resources</h1><p>${link("Books", "/library")}</p>${markdownHtml(content)}<h2>PDF Resources</h2><ul>${pdfs.map(pdf =>
    safeNewsUrl(pdf.pdfUrl, true) ? `<li>${link(pdf.title, `/resources/pdf?url=${encodeURIComponent(pdf.pdfUrl)}&title=${encodeURIComponent(pdf.title)}`)} · ${link("Download PDF", pdf.pdfUrl)}</li>` : ""
  ).join("")}</ul>`);
}

export function libraryHtml() {
  return publicPageHtml(`<p>${link("Resources", "/resources")}</p><h1>Books</h1><p>A collection of tomes by RTSG.</p><ul>${libraryBooks.map(book =>
    `<li><h2>${escapeHtml(book.title)}</h2><p>${escapeHtml(book.author)}</p></li>`
  ).join("")}</ul>`);
}
