# RTSG public-site discoverability

The existing animated React homepage and About scrollytelling page retain their design and normal behavior. The server now sends a readable, semantic initial HTML document to every visitor (without inspecting user-agent strings). The original React app takes over on mount. The reading view remains available if JavaScript is unavailable. It uses shared editorial text, real links and the current About CMS revision, rather than separate crawler-only copy.

## Included

- Descriptive homepage/About page metadata, canonical URLs, Organization/WebSite/AboutPage JSON-LD, and official social profile links. NewsMediaOrganization metadata identifies RTSG News as part of the same collective.
- Initial HTML for Home, About, the community articles list and published articles, Resources, Books, and Contact. News listings and published news articles retain their prior full initial HTML and NewsArticle metadata.
- Published content only; archive restrictions and construction mode are preserved. The main homepage/About/community pages return a temporary 503 with Retry-After during site-wide construction mode. Private pages and unavailable article URLs are noindex.
- The main sitemap covers public editorial pages. The dedicated news archive sitemap includes older published news articles (up to the standard sitemap limit) and the news-specific sitemap contains only eligible articles from the last 48 hours.
- robots.txt allows public rendering requests to the tRPC endpoint while other API paths remain disallowed. Raw tRPC JSON is marked noindex. All existing procedure authorization stays in place. No Google-Extended restriction is added by the application; any external CDN/firewall policy must be checked separately.

## Live Cloudflare finding (December 26, 2026)

Both [main-domain robots.txt](https://rtsg.org/robots.txt) and [news-domain robots.txt](https://news.rtsg.org/robots.txt) currently include a Cloudflare-managed block with `Content-Signal: search=yes,ai-train=no,use=reference` and `User-agent: Google-Extended / Disallow: /`. Ordinary Google Search indexing is allowed; the Google-Extended opt-out restricts Gemini's non-Search grounding and training uses. Google-Extended is not a Search ranking signal. The application changes do not remove the edge policy, and it was not changed during implementation.

If RTSG elects to permit direct Gemini grounding, review the Cloudflare crawler policy and consider a narrowly scoped allowance for the public homepage and About page. Google-Extended also controls foundation-model training, so this is a separate editorial decision, not a requirement for ordinary Google Search or Google News. Do not unblock the archive or private routes.

## Deployment and verification

1. Run `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm test`, and `pnpm build`. Deploy the Express server and its built client together; a static-only host cannot serve the new server HTML or dynamic sitemaps. No database migration is needed for this change.
2. Ensure public site construction mode is off if RTSG intends the homepage and About to be publicly indexed. The separate locked research archive can remain locked.
3. Check the deployed responses with a normal request and crawler user agent (do not use the crawler user agent to bypass access controls). Representative commands:
   ```sh
   curl -i https://rtsg.org/robots.txt
   curl -i https://rtsg.org/sitemap.xml
   curl -sS https://rtsg.org/about
   curl -sS -A 'Googlebot' https://rtsg.org/about
   curl -i https://news.rtsg.org/sitemap.xml
   curl -i https://news.rtsg.org/news-sitemap.xml
   ```
   The raw HTML should contain the actual About text and chapter links. Inspect a published news article linked in the news sitemap for its full text and NewsArticle JSON-LD in the original response. Check that public pages return 200, canonical URLs point to the public domain, and no CDN-level challenge or X-Robots-Tag noindex applies to those pages.
4. In [Google Search Console](https://search.google.com/search-console/), verify the Domain property for `rtsg.org` (covers subdomains). Submit:
   - `https://rtsg.org/sitemap.xml`
   - `https://news.rtsg.org/sitemap.xml`
   - `https://news.rtsg.org/news-sitemap.xml`
5. Use URL Inspection → Test Live URL on the homepage, About page, News homepage, and representative published news articles. In the tested HTML, confirm the visible text matches the page. Request indexing after deployment, particularly for the homepage/About page and recent articles. Monitor page indexing reports and use [Rich Results Test](https://search.google.com/test/rich-results) for NewsArticle.
6. If Google's live tests cannot fetch pages, inspect the hosting/CDN's firewall or verified crawler logs for access challenges, redirects or incorrect HTTP status. Avoid indiscriminately disabling security features or trusting spoofable user-agent strings.

References: [JavaScript SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), [Organization structured data](https://developers.google.com/search/docs/appearance/structured-data/organization), [request recrawling](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl), [Google-Extended](https://developers.google.com/crawling/docs/google-extended), [news SEO procedures](news-seo.md).

Google controls recrawling, indexing, ranking, and AI answers. Publishing these changes and requesting recrawling do not guarantee immediate inclusion or a particular placement.
