import DOMPurify from "isomorphic-dompurify";
import { blocksToHtml, classifyContent } from "./articleContent";

// One policy for every place article HTML is written, previewed, published or rendered.

const ALLOWED_TAGS = [
  "p", "br", "strong", "em", "b", "i", "u", "s", "del", "sub", "sup",
  "h1", "h2", "h3", "h4", "h5", "h6",
  "ul", "ol", "li", "blockquote", "hr", "pre", "code",
  "a", "span", "div", "img", "figure", "figcaption",
  "table", "thead", "tbody", "tr", "th", "td",
];

const ALLOWED_ATTR = ["href", "target", "rel", "src", "alt", "title", "style", "width", "height", "colspan", "rowspan"];

// http(s), mailto, tel, same-site paths, anchors, and base64 raster images
const ALLOWED_URI = /^(?:(?:https?|mailto|tel):|data:image\/(?:png|jpe?g|gif|webp);base64,|\/(?!\/)|#)/i;

const SAFE_STYLE_PROPS = new Set([
  "text-align", "font-weight", "font-style", "text-decoration", "color", "background-color",
]);

function filterStyle(value: string): string {
  return value
    .split(";")
    .map(d => d.trim())
    .filter(d => {
      const idx = d.indexOf(":");
      if (idx < 0) return false;
      const prop = d.slice(0, idx).trim().toLowerCase();
      const val = d.slice(idx + 1).toLowerCase();
      return SAFE_STYLE_PROPS.has(prop) && !/url\s*\(|expression|javascript:|@import/.test(val);
    })
    .join("; ");
}

const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,/i;

DOMPurify.addHook("uponSanitizeAttribute", (_node, data) => {
  // DOMPurify permits any data: URI on <img> by default; only raster images are allowed here
  if (data.attrName === "src" && /^\s*data:/i.test(data.attrValue) && !SAFE_DATA_IMAGE.test(data.attrValue.trim())) {
    data.keepAttr = false;
    return;
  }
  if (data.attrName === "style") {
    const filtered = filterStyle(data.attrValue);
    if (filtered) data.attrValue = filtered;
    else data.keepAttr = false;
  }
});

DOMPurify.addHook("afterSanitizeAttributes", node => {
  if (node.tagName === "A" && node.getAttribute("href")) {
    node.setAttribute("rel", "noopener noreferrer");
  }
});

export function sanitizeArticleHtml(html: string): string {
  return DOMPurify.sanitize(html ?? "", {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: ALLOWED_URI,
  });
}

export type PreparedContent = { ok: true; html: string } | { ok: false; error: string };

/** Converts any historic stored body (HTML or BlockNote JSON) to sanitized HTML. */
export function prepareArticleHtml(raw: string | null | undefined): PreparedContent {
  const c = classifyContent(raw);
  switch (c.kind) {
    case "empty":
      return { ok: true, html: "" };
    case "html":
      return { ok: true, html: sanitizeArticleHtml(c.html) };
    case "blocks":
      return { ok: true, html: sanitizeArticleHtml(blocksToHtml(c.blocks)) };
    default:
      return { ok: false, error: "Article body is unreadable. Restore an earlier revision." };
  }
}

/** For rendering: sanitized HTML, or an empty string when the body is unreadable. */
export function renderableHtml(raw: string | null | undefined): string {
  const p = prepareArticleHtml(raw);
  return p.ok ? p.html : "";
}

export function htmlToPlainText(html: string): string {
  return (html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function readingStats(html: string): { wordCount: number; readingTime: number } {
  const words = htmlToPlainText(html).split(" ").filter(Boolean).length;
  return { wordCount: words, readingTime: Math.max(1, Math.ceil(words / 200)) };
}
