# Sources Archive

> **Development paused.** The shared release switch in `shared/archiveAvailability.ts` currently displays a minimal under-construction page at all archive URLs, disables archive reads, edits, access-code redemption, new checkouts and file requests, and pauses background indexing. Existing source code, database records and Stripe webhook processing remain intact. The authenticated billing-portal API is retained for existing customers; review any active subscriptions in Stripe before deployment, since the switch does not cancel or suspend recurring charges. Set the switch to `false` and rebuild when ready to resume development.

Implemented at `/archive`, with a discreet entrance at the bottom of Resources. It uses the existing React/tRPC application, registered RTSG accounts, MySQL/Drizzle, staff roles, Stripe account and R2 credentials. It is intentionally absent from the main navigation.

## Admin code switch

Open **Admin Dashboard → Settings → Sources Archive — Code Access**.

- **Enabled:** logged-in users can redeem the current code, and unrevoked code grants authorize read/search/download access.
- **Disabled:** new redemption is rejected and all existing code grants stop authorizing access. Enforcement occurs on every protected API and file request, including bookmarks. Already downloaded files cannot be recalled. The displayed session status refreshes every 15 seconds and on window focus.
- Re-enabling restores unrevoked grants. It never changes paid or staff access.
- Save or rotate a code using the password field. Only its randomly salted scrypt hash is stored. Neither the plaintext nor hash is returned by any policy/status endpoint. Code access starts disabled and cannot be enabled until configured.
- To provision the initial code, enter the value supplied in the project brief into the admin password field over HTTPS, save, then enable the switch. Its plaintext is deliberately absent from the repository and frontend bundles.
- Rotation changes future redemption, while existing account grants persist. Individual **Revoke** prevents access and prevents that account redeeming the same/new code to undo revocation. **Restore** explicitly reverses individual revocation.
- Policy changes and grants are transactional and audited; policy edits serialize with redemption. Brute-force limits are stored in MySQL: five submissions per account and twenty per network peer per fifteen minutes. Behind a reverse proxy the peer limit is shared by that proxy; adjust the policy in `server/archive/access.ts` for your deployment's trusted network topology before scaling.

## Deployment

1. Back up the database and deploy the migration before making `/archive` available. MySQL 8 / InnoDB is required for full-text indexes, JSON, transactions and worker `SKIP LOCKED`.
2. Set the normal application `DATABASE_URL` and run **`pnpm exec drizzle-kit migrate`** with the production environment loaded. This applies migration `0014_sources_archive` after the existing migrations. Do not use schema push as a replacement: the migration also adds native FULLTEXT indexes and seeds nine categories and exactly ninety subcategories. Seeds use stable identifiers and do not overwrite existing directory changes when replayed. The migration's table creation is managed by Drizzle's migration journal and should be applied once, not manually rerun.
3. Configure the Stripe and private-storage settings below.
4. Build with `pnpm build`, then start with `NODE_ENV=production pnpm start` through the existing hosting process. Permit outbound connections to Stripe and R2. Ensure the existing reverse proxy forwards archive paths/API routes without public caching or body logging.
5. Sign into the admin dashboard, configure the initial code if desired and explicitly enable it. Assign the existing registered RTSG account role `admin` or `moderator` to operators. A dashboard-only credential can manage policy/directories, but posting and uploading require a registered staff account, as do all other archive sessions.
6. Run the live acceptance checks below with Stripe test mode and a staging private bucket before switching to live payments.

No production database, Stripe product/price, webhook destination or bucket has been created or modified by this implementation.

## Environment

| Variable                                   | Purpose                                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                             | Existing MySQL 8 database; required.                                                                               |
| `SITE_URL`                                 | Canonical HTTPS site origin, e.g. `https://rtsg.org`; used for billing return URLs and mutation Origin validation. |
| `STRIPE_SECRET_KEY`                        | Existing server-side Stripe secret; test/live mode must match the price and webhook.                               |
| `STRIPE_WEBHOOK_SECRET`                    | Existing signing secret for `/api/stripe/webhook`.                                                                 |
| `ARCHIVE_STRIPE_PRICE_ID`                  | Dedicated active recurring USD price, 500 cents, monthly, interval count one.                                      |
| `R2_ACCOUNT_ID`                            | Existing Cloudflare account.                                                                                       |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Existing server-side R2 credentials, authorized for the archive bucket.                                            |
| `ARCHIVE_R2_BUCKET_NAME`                   | Required separate private bucket; must differ from the public `R2_BUCKET_NAME`.                                    |
| `ARCHIVE_MAX_UPLOAD_MB`                    | Optional upload limit, default 25 MB, clamped to 1–50 MB. Match reverse-proxy limits.                              |
| `ARCHIVE_PDFTOTEXT_BIN`                    | Optional path to Poppler `pdftotext`, default executable name.                                                     |
| `ARCHIVE_PYTHON_BIN`                       | Optional Python 3 executable path for DOCX extraction, default `python3`.                                          |
| `ARCHIVE_INDEXER_ENABLED`                  | Set to `false` to stop this app process polling the indexing queue. Default enabled.                               |

The code hash/policy is stored in the existing settings table, not a client environment variable. No extra npm packages are required.

## Stripe configuration

Create a **Sources Archive** product and **$5.00 USD / month** recurring price in the existing Stripe account. Set `ARCHIVE_STRIPE_PRICE_ID` to that price ID. The checkout endpoint validates the price, associates the existing user with a stable Stripe customer and reuses open checkout sessions; account-level database locking and Stripe idempotency keys prevent accidental concurrent duplicates.

Keep the existing signed webhook endpoint **`https://rtsg.org/api/stripe/webhook`** and add:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
- `customer.subscription.paused`, `customer.subscription.resumed`
- `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`

Retain the existing store/donation events. Archive events are handled after signature verification and before store fulfillment, so archive checkouts never create Printful orders. Events fetch the current subscription from Stripe, verify the customer/account and price, and update subscription rows atomically with event ordering guards. Duplicate events are harmless. Return URLs grant no access. A paid invoice of at least 500 cents establishes a paid-through time; an unpaid renewal does not extend it. An active or past-due subscription authorizes only its already-paid period; cancelled, unpaid, incomplete, paused and trial subscriptions do not authorize. Cancellation at period end retains access until Stripe ends the subscription. Independent code grants survive subscription expiry.

Enable **Stripe Customer Portal** in the same account, including payment-method changes and cancellation at the end of the billing period. The archive's **Account / Billing** command opens the portal for the user's associated customer. Stripe owns billing authentication and cancellation UI. Dispute/refund-specific automatic revocation is not implemented; operators must handle those in Stripe and cancel the subscription if appropriate.

Reference: [Stripe subscription webhook documentation](https://docs.stripe.com/billing/subscriptions/webhooks).

## Storage and extraction

The existing resource storage uses a public `rs.rtsg.org` bucket, so it cannot safely hold protected files. Create a **separate private R2 bucket**. Disable its public `r2.dev` URL, public custom domains, public listing/access and any public Worker routes. Give the application's existing R2 credentials access to this bucket and set `ARCHIVE_R2_BUCKET_NAME`. The server rejects using the public resource bucket as its archive bucket. Bucket privacy must be confirmed in Cloudflare; a different bucket name alone does not establish privacy.

Files are stored under random object identifiers. The database retains display names and metadata. Uploads authenticate registered staff before buffering their bodies, enforce a bounded size, accept a restricted research file allowlist and validate signatures for binary formats. HTML, SVG, JavaScript and executable formats are rejected. Readers receive files through `/api/archive/files/:id`; each request rechecks account clearance and the associated entry. No public object URLs, private object keys or presigned bearer URLs are returned. PDF/raster previews use the authorized proxy, `nosniff` and a sandbox CSP; office and text files download as attachments. Proxies/CDNs must preserve private/no-store headers.

The durable attachment queue polls every thirty seconds, indexing up to five files per tick with row locks. Text/Markdown/CSV use built-in UTF-8 extraction. Install Poppler (`pdftotext`) for text-based PDFs and Python 3 for DOCX extraction using the standard library. Extraction runs with bounded output and a fifteen-second timeout; DOCX XML size is capped. Text is capped at 150,000 characters per attachment. No OCR is installed: scanned PDFs are explicitly marked **FULL TEXT NOT INDEXED**, as are unsupported formats or unavailable extractors. Filenames and entry metadata remain searchable. XLS/XLSX, DOC, images and OCR are not full-text indexed. Missing extraction tools do not prevent uploading or posting. Failed/unavailable extraction statuses can be requeued by an operator after fixing tooling; no retry console is implemented.

Uploads interrupted before attachment creation or abandoned drafts can leave unlinked objects. No automatic object garbage collection or antivirus scanner is included. Configure a reviewed periodic cleanup process for unlinked uploads; never delete objects attached to retained entries. Current upload rate limit is sixty files per registered operator per hour.

## Content and navigation

The terminal boot lasts about 2.8 seconds, is skippable, runs once per browser session and respects reduced motion. CRT effects can be switched off. Authentication options work as buttons or numeric commands. Existing login/registration returns to the archive.

Choose a top category and subcategory; registered staff can **Transmit** text/Markdown, paste images, drop/select multiple files, preview Markdown and expand optional metadata. Use Ctrl/Cmd+Enter to submit. Subscribers and code users have read/search/download access only. Entry actions let staff edit, move, pin, archive and restore materials; archiving preserves the record and its files. Use the archived-entry filter to restore entries. All changes are audited. Editing an entry can remove its attachments from that entry, which makes those files inaccessible until relinked by an authorized workflow; it does not publicly expose them.

Admins manage directories in **Settings → Sources Archive → Archive directories**. Edit a directory's name, numeric display order and archived status, or create a top category/subcategory. IDs and reference URLs remain stable. Category parent relationships cannot be changed. There is no destructive directory deletion.

Global search supports AND keywords, quoted phrases, relevance/date ordering, category/subcategory scope, author, tag, upload-date and MIME-type filters, with thirty results per page. Ctrl/Cmd+K focuses search. Bookmarkable URLs preserve filters/directories; `/archive?entry=421` is a permanent account-protected reference. Native MySQL full-text token lengths, stopwords and language tokenization apply, including limitations for short terms and languages requiring an ngram parser. Tag/author/date filters complement native search. Search highlights title/description matches; attachment-text-only matches return the parent entry without a highlighted extracted-text snippet. There is no external search index.

Archive paths return `X-Robots-Tag: noindex, nofollow, noarchive`, private/no-store headers and matching HTML metadata. They are excluded from robots navigation and never added to sitemaps, public feeds or existing public search. These discovery controls supplement server authorization.

## Validation and live checks

Automated coverage exercises real archive policy/router functions with a transactional in-memory database test double (not a live MySQL instance), subscription webhook synchronization with mocked Stripe state, and protected file handlers. It covers policy enable/disable/re-enable, code hashing/rotation, persistent rate limits, revocation, staff and paid access, entitlement combinations, direct API/file rejection, subscription renewal/failure/expiry/duplicates, wrong-product/customer protection, origin checks, file validation and all 90 seeds.

Validation completed: `pnpm check` passed, `pnpm test` passed all 58 tests (20 archive tests and 38 existing tests), `pnpm build` passed, and `git diff --check` passed. The build retains its existing large-chunk warnings.

Before production launch, verify on staging:

1. Apply migrations against real MySQL and check nine categories, ninety subcategories and FULLTEXT indexes.
2. Purchase in Stripe test mode; verify signed delivery grants access only after paid confirmation. Test renewal, failed renewal, duplicate deliveries, cancellation and portal access. Confirm a shop purchase/donation still follows its existing path.
3. Provision a code, redeem it on a registered account, then disable code access. Check direct search and download rejection from the already-open session; confirm a paid account/staff account retains access. Re-enable and test individual revocation/rotation.
4. Confirm the private R2 bucket cannot be fetched without credentials; upload representative files, open/download as each account type, and verify rejection after revocation. Confirm text extraction/search and unsupported/scanned status indicators.
5. Check desktop/mobile layouts, reduced motion, numeric authentication, composer shortcuts, keyboard focus, attachment progress/retry and permanent links in a real browser.

A browser launch was blocked by the current execution sandbox, so desktop/mobile visual verification has not been completed. Stripe/R2/live-database end-to-end checks require configured staging services and have not been performed here.

## Files

New: `client/src/pages/Archive.tsx`, `client/src/pages/archive.css`, `client/src/components/ArchiveAdmin.tsx`, `server/archive/access.ts`, `server/archive/router.ts`, `server/archive/storage.ts`, `server/archive/billing.ts`, `server/archive/indexer.ts`, `server/archive/archive.test.ts`, `drizzle/0014_sources_archive.sql`, `drizzle/meta/0014_snapshot.json`, and this guide.

Updated: app routing/layout, Resources entrance, login return destination, admin settings, Drizzle schema/journal, root API router, server startup, shared Stripe webhook dispatch and archive SEO metadata/robots rules.
