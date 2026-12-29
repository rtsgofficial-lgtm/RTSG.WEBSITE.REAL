# RTSG News search visibility

## Deploy (requires database migration)

1. Back up the affected database tables and ensure migration `0015_news_publication_dates` is applied before starting the updated application. If intentionally paused earlier migrations are pending (notably `0014_sources_archive`), run only the SQL in `0015_news_publication_dates.sql` against the existing database; do not insert an out-of-order row in `__drizzle_migrations`, since Drizzle uses the highest timestamp to skip older migrations. The SQL is replay-safe, so the normal `pnpm exec drizzle-kit migrate` command can record it when the earlier migrations are ready to be applied. Migration `0015_news_publication_dates` adds `news_articles.publishedAt` and backfills existing published rows using their original creation time (the true first publication time was not previously recorded). It intentionally does not treat an update, feature flag, or republish as a new first publication.
2. Install from the committed lockfile using the project's pnpm version, build (`pnpm build`), and deploy the server as usual. A static-only deployment will not provide the dynamic sitemap and server-rendered markup.
3. Verify the production responses:
   - [News robots.txt](https://news.rtsg.org/robots.txt) lists the two news-host sitemaps.
   - [News archive sitemap](https://news.rtsg.org/sitemap.xml) lists the news homepage, sections, and published article URLs, including older articles.
   - [News sitemap](https://news.rtsg.org/news-sitemap.xml) contains the most recent 48 hours of published articles (up to 1,000); an empty valid sitemap is expected if none were published.
   - Fetch an existing published article directly and check its initial HTML for a single canonical URL, JSON-LD NewsArticle, headline, byline, `time` and body. A nonexistent or draft article URL must return 404/noindex.
   - Main-domain news aliases remain usable and canonicalize to the matching `https://news.rtsg.org/articles/{id}/{slug}` URL. Main-domain sitemap lists its own canonical pages, not duplicate news article aliases.

## Production migration record — December 26, 2026

- Applied the news-only schema change on RTSG's Railway production MySQL service. All six published articles received their original creation timestamps; two drafts remain without a publication timestamp.
- All eight rows and all pre-existing article fields matched the same SHA-256 aggregate before and after the migration.
- Verified a private logical SQL backup of `news_articles` and `__drizzle_migrations` on the persistent MySQL volume: `/var/lib/mysql/rtsg-news-pre-0015-59i5HX.sql`. This is a same-volume backup of the affected tables, not a full database or off-site snapshot.
- `0014_sources_archive` remains paused and unapplied. The news change was intentionally not inserted ahead of it into Drizzle's timestamp-based migration journal; the replay-safe SQL allows the normal migration runner to record it after the archive migration is approved.
- Just before deploying the new news code, rerun the replay-safe news-only SQL if any articles have been published by the old backend since this change. It backfills only published rows whose publication timestamp is still NULL.

## Search Console

Verify the `news.rtsg.org` URL-prefix property (or `rtsg.org` Domain property covering all subdomains) in [Google Search Console](https://search.google.com/search-console/). Submit the two **news-subdomain** sitemap URLs above in the verified property. Use URL Inspection's live test on representative newly published articles and validate article structured data using [Rich Results Test](https://search.google.com/test/rich-results). Monitor the Search results performance report filtered to News and the Google News report when available. There is no guarantee of placement or indexing.

Google's guides: [news sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/news-sitemap), [article structured data](https://developers.google.com/search/docs/appearance/structured-data/article), [news policies](https://support.google.com/news/publisher-center/answer/6204050).

## Editorial and safety notes

- Use unique, descriptive headlines, representative crawlable cover images, accurate bylines, first-publication dates, and source links. Prefer actual reporting for news and distinguish editorials/analysis.
- News pages link to RTSG's existing About and Contact pages. Editorial/ownership/corrections policies and author biographies should be supplied and approved by RTSG; they were not invented.
- Published article HTML is parsed and allowlisted before initial server rendering and the public detail API delivers the same cleaned HTML. Active content (e.g. scripts, event handlers, iframes) and arbitrary inline styles are not emitted; stored source and private editor/draft data remain unchanged. If media embeds are needed, add explicitly supported, safe embed types rather than allowing raw active HTML.
- The main news routes remain client-interactive; initial HTML contains actual public article content or the news listing links, not bot-only content.

## Local validation

`pnpm check`, `pnpm exec vitest run server/newsSeo.test.ts server/codexPublisher.test.ts`, and `pnpm build`. The tests use fixtures and do not write to a production database.

**December 28 archive migration update:** Production migration 0014 has now been applied and recorded, with a verified full logical backup. At that time migration 0015 remained replay-safe and unrecorded. Production migrations 0015, 0016 and 0017 have since been applied and recorded in order, after a full logical database backup; they need not be rerun.
