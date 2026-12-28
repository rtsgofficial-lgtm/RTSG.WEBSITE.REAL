import { parseFragment, type DefaultTreeAdapterMap } from "parse5";

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Parse before filtering: encoded schemes, malformed tags and foreign namespaces
// must not become executable markup when a stored article is sent in an HTML response.
const allowed = new Set(
  "p h1 h2 h3 h4 h5 h6 br hr strong b em i u s strike del ins blockquote ul ol li pre code a img figure figcaption table thead tbody tfoot tr th td caption div span sub sup mark abbr dl dt dd".split(
    " "
  )
);
const voidTags = new Set(["br", "hr", "img"]);
const discard = new Set([
  "script",
  "style",
  "template",
  "iframe",
  "object",
  "embed",
  "noscript",
  "textarea",
  "title",
  "form",
  "input",
  "button",
  "select",
  "option",
  "link",
  "meta",
  "base",
]);

export function safeNewsUrl(
  value: string | null | undefined,
  image = false
): string | undefined {
  if (!value?.trim()) return;
  const normalized = value.trim();
  if (/[\u0000-\u001f\u007f]/.test(normalized)) return;
  try {
    const url = new URL(normalized, "https://news.rtsg.org/");
    if (
      url.protocol === "https:" ||
      url.protocol === "http:" ||
      (!image && url.protocol === "mailto:")
    ) {
      return normalized;
    }
  } catch {
    /* invalid URL */
  }
}

type Child = DefaultTreeAdapterMap["childNode"];

function renderNode(node: Child): string {
  if ("value" in node) return escapeHtml(node.value);
  if (
    !("tagName" in node) ||
    node.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
    discard.has(node.tagName)
  )
    return "";
  const tag = node.tagName;
  const children = node.childNodes.map(renderNode).join("");
  if (!allowed.has(tag)) return children;
  const attrs: string[] = [];
  for (const attr of node.attrs) {
    if (attr.namespace || attr.prefix) continue;
    const { name, value } = attr;
    let safe: string | undefined;
    if (tag === "a" && name === "href") safe = safeNewsUrl(value);
    else if (tag === "img" && name === "src") safe = safeNewsUrl(value, true);
    else if (["alt", "title"].includes(name)) safe = value;
    else if (
      ["width", "height", "colspan", "rowspan", "start"].includes(name) &&
      /^\d{1,5}$/.test(value)
    )
      safe = value;
    if (safe !== undefined) attrs.push(` ${name}="${escapeHtml(safe)}"`);
  }
  if (tag === "a") attrs.push(' rel="noopener noreferrer"');
  if (tag === "img" && !attrs.some(attr => attr.startsWith(" src="))) return "";
  return `<${tag}${attrs.join("")}>${voidTags.has(tag) ? "" : `${children}</${tag}>`}`;
}

export function sanitizeNewsHtml(html: string) {
  return parseFragment(html).childNodes.map(renderNode).join("");
}

export function publicNewsArticle<
  T extends {
    content: string;
    coverImageUrl?: string | null;
    authorXUrl?: string | null;
    viewCount?: number;
  },
>(article: T) {
  const { viewCount: _privateViewCount, ...publicFields } = article;
  return {
    ...publicFields,
    content: sanitizeNewsHtml(article.content),
    coverImageUrl: safeNewsUrl(article.coverImageUrl, true) ?? null,
    authorXUrl: safeNewsUrl(article.authorXUrl, true) ?? null,
  };
}
