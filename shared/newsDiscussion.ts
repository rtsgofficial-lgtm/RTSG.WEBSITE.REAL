/** Same-origin session handoff keeps the email out of URLs and referrer logs. */
export const NEWS_COMMENT_EMAIL_KEY = "rtsg:news-comment-signup-email";

export function newsDiscussionReturnPath(path: string | null, isNewsHost: boolean): string | null {
  if (!path) return null;
  const route = isNewsHost ? /^\/articles\/\d+(?:\/[a-z0-9-]+)?#news-comments$/ : /^\/news\/articles\/\d+(?:\/[a-z0-9-]+)?#news-comments$/;
  return route.test(path) ? path : null;
}
