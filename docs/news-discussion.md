# News discussions and private view counts

## Release
- Back up the database before the schema change. The new, additive migration is `drizzle/0016_news_comments.sql`. It creates only a dedicated news-comments table, with indexes and an article foreign key that cascades on article deletion. Existing community comments and news articles are not rewritten.
- Production migrations 0014 through 0017 have been applied and recorded (see [news SEO deployment record](news-seo.md)). For another environment, if an earlier archive migration is intentionally paused, **do not run the entire migration journal or mark 0016 applied ahead of it**. Apply only the replay-safe SQL in `0016_news_comments.sql` on MySQL, after verifying the current news schema and an appropriate backup. Otherwise use the normal migration runner. The isolated CREATE TABLE IF NOT EXISTS may be replayed when the complete migration chain is approved.
- Build and deploy both the Express server and web client together. No new secrets are needed; comments use the same RTSG account, existing Cloudflare Turnstile configuration, mute rules, and anti-spam guard as community comments.
- If the new table has not yet been created, news listings and articles remain readable, with comment totals unavailable until the migration is applied. The discussion UI displays a retryable unavailable state.

## Behavior
- Public readers can read discussions and see actual comment totals on News listings. Signing up from a discussion pre-fills the user's email in the existing account screen via same-origin sessionStorage, without exposing the address in a URL. On login or registration the reader returns to the same article's discussion.
- Comments are plain text, capped at 3,000 characters, and require account authentication and the existing security check. Account owners can delete their own comments; staff can moderate. Dashboard bulk comment deletion removes both community and news comments. Published articles alone expose their discussions.
- Share uses the canonical news URL for Facebook and X. Instagram uses the copy-link and open-Instagram workflow; compatible browsers also support native device sharing.
- A news article view is recorded on opening a successfully loaded public article in the browser, not when crawling its server HTML or previewing an administrative draft. The atomic count is a page-open count, not a unique-visitor metric, and does not change editorial timestamps. Historical views before tracking began cannot be reconstructed. Counts are returned only by the authorized admin news-directory endpoint; public listing, featured, detail, and bootstrap responses omit them. The dashboard refreshes the counts every minute while open.

## Tests
Run `pnpm check`, `pnpm test`, and `pnpm build`. The test suite verifies public analytics exclusion, account-only comments, muted accounts, moderation, pagination, and return-path validation. Before production release, smoke-test a published article and a draft, an authenticated comment, signup return, and an admin view-count increment against the migrated database.
