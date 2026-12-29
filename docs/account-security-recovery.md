# Account security hotfix — deployment and recovery

**Urgent: deploy the new application code.** The former registration handler could attach a password to a previously existing user record lacking local credentials without proving mailbox ownership. This potentially included staff accounts. Merely preventing duplicate credential emails would not fix it.

## Behavior after deployment

- Registration reserves a new ordinary-user identity only if neither a user nor credential already owns the normalized email. It never returns an existing user, sets a password, or creates a session. The new account is inactive for authentication until the recipient opens the emailed setup link and chooses a password.
- Forgot password handles both credentialed accounts and legitimate legacy accounts lacking credentials. Multiple matching users or inconsistent credential ownership fail closed and require manual investigation. Messages are generic so they do not explicitly reveal whether a mailbox exists.
- New link tokens are random, hashed in the existing token table with a new purpose/version namespace, expire in 30 minutes, and are consumed atomically. Confirmation updates or creates the credential only after checking the exact account and mailbox binding, clears login lockout, and invalidates all outstanding links for that account. The URL fragment avoids putting the token in the site's request URL. Older reset links are intentionally invalidated.
- The incident response intentionally rejects all old password hash encodings and old website session cookies. Existing users must use **Forgot password / Verify existing account** once to prove email control and set a new password. Passwords created by the former unsafe linking route cannot be used again. Subsequent verified password resets revoke previous sessions via a keyed credential-revision proof in the session JWT. No password hash is sent to clients.
- The existing separate dashboard username/password authentication is unchanged. Website account authorization is still checked for each protected API and archive-file request.
- No user data, roles, article ownership, purchases, archive records or mailbox addresses are rewritten by the deploy. No database migration is necessary: the existing credential and recovery-token columns already support the new versioned encodings.

## Production diagnostics

Read-only production diagnostics found 35 users (all have email addresses), 13 without local credentials, no duplicate normalized email groups, and five credential rows created more than five minutes after their user record. The latter is a review signal, not proof of malicious access. Before the delivery test, there was one password reset token row, two reset rate-limit rows, and no messages in the recent Resend listing.

The Railway website service has a configured `RESEND_API` key; the Resend domain `rtsg.org` is verified. A user-authorized harmless diagnostic message from `store@rtsg.org` to the RTSG inbox was accepted and recorded as delivered by Resend, and the user confirmed receipt. No actual password-reset token was included in that test. Account emails now use the verified Resend HTTPS API endpoint directly, await the provider response with a deadline, attach an idempotency key, and log the provider message ID or sanitized rejection reason (never tokens, credentials or recipients).

Default account sender is `RTSG <store@rtsg.org>`. Optional `AUTH_EMAIL_FROM` can override it with another verified sender. `RESEND_API` or `RESEND_API_KEY` is required. Default URL is `https://rtsg.org/reset-password`; `PASSWORD_RESET_BASE_URL` may override the origin to an approved HTTPS RTSG host. Do not expose API keys, raw reset URLs or password hashes in logs or messages.

## Deployment checklist

1. Push the hotfix to GitHub and let Railway deploy the new code. Do not roll back to the vulnerable version. If deployment has to wait, restrict website authentication access at the edge rather than permit unsafe signup.
2. Use a mailbox you control to request a fresh reset link, set a password, sign in, and confirm the old link cannot be reused. Check new signup with another controlled address; it must not grant a session until the email link is consumed.
3. Inform existing users that they must verify/reset their password once. Do not ask users to share reset links or passwords. Accounts with ambiguous identity mappings require separate ownership verification rather than manual blind credential linking.
4. Review the five late-linked credentials and administrator/moderator accounts, user role changes, admin audit logs, publisher tokens, archive grants/requests and any suspicious access. Preserve relevant logs and records; absence of logs is not evidence of absence of unauthorized access. Revoke suspicious privileges or tokens only after verifying their scope.

The diagnostics did not modify existing production users or credentials. The harmless email test verified infrastructure; the full corrected registration/recovery workflow requires the new code to be deployed.
