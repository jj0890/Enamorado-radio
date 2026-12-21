import { describe, it, expect } from "vitest";
import { classifyContent, blocksToHtml } from "../shared/articleContent";
import { prepareArticleHtml, renderableHtml, sanitizeArticleHtml, readingStats } from "../shared/sanitizeHtml";

const blocks = [
  { id: "1", type: "heading", props: { level: 2 }, content: [{ type: "text", text: "Local music", styles: {} }] },
  {
    id: "2", type: "paragraph",
    content: [
      { type: "text", text: "Hello ", styles: {} },
      { type: "text", text: "world", styles: { bold: true } },
      { type: "link", href: "https://example.com", content: [{ type: "text", text: "link", styles: {} }] },
    ],
  },
  { id: "3", type: "bulletListItem", content: [{ type: "text", text: "one", styles: {} }] },
  { id: "4", type: "bulletListItem", content: [{ type: "text", text: "two", styles: {} }] },
  { id: "5", type: "numberedListItem", content: [{ type: "text", text: "first", styles: {} }] },
  { id: "6", type: "quote", content: [{ type: "text", text: "Quoted", styles: {} }] },
  { id: "7", type: "image", props: { url: "https://x.test/a.jpg", caption: "Cap" } },
  { id: "8", type: "paragraph", content: [] },
];

describe("classifyContent", () => {
  it("handles every stored shape", () => {
    expect(classifyContent("").kind).toBe("empty");
    expect(classifyContent(null).kind).toBe("empty");
    expect(classifyContent("<p>Previous body</p>").kind).toBe("html");
    expect(classifyContent(JSON.stringify(blocks)).kind).toBe("blocks");
    expect(classifyContent("[not json").kind).toBe("invalid");
    expect(classifyContent('{"a":1}').kind).toBe("invalid");
    expect(classifyContent("[1,2]").kind).toBe("invalid");
  });
});

describe("October JSON drafts", () => {
  const html = renderableHtml(JSON.stringify(blocks));
  it("render as real HTML with no serialized JSON", () => {
    expect(html).toContain("<h2>Local music</h2>");
    expect(html).toContain("<strong>world</strong>");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(html).toContain("<ol><li>first</li></ol>");
    expect(html).toContain("<blockquote><p>Quoted</p></blockquote>");
    expect(html).toContain("<figcaption>Cap</figcaption>");
    expect(html).not.toContain('"type"');
    expect(html).not.toContain("<p></p>");
  });
  it("normalizes on publish even when the body was never edited", () => {
    const r = prepareArticleHtml(JSON.stringify(blocks));
    expect(r.ok && r.html.startsWith("<h2>")).toBe(true);
  });
});

describe("unreadable bodies", () => {
  it("are rejected for publishing and render as empty", () => {
    expect(prepareArticleHtml("[broken").ok).toBe(false);
    expect(renderableHtml("[broken")).toBe("");
  });
});

describe("sanitizer policy", () => {
  it("removes scripts, handlers, iframes and hostile URLs", () => {
    const dirty =
      '<p onclick="x()">a</p><script>alert(1)</script><iframe src="https://evil"></iframe>' +
      '<a href="javascript:alert(1)">j</a><img src="x" onerror="alert(1)">' +
      '<a href="data:text/html;base64,AAAA">d</a><img src="data:image/svg+xml;base64,AAAA">';
    const clean = sanitizeArticleHtml(dirty);
    expect(clean).not.toMatch(/script|iframe|onclick|onerror|javascript:|data:text|svg/i);
    expect(clean).toContain("<p>a</p>");
  });
  it("keeps the formatting the editor produces", () => {
    const html =
      '<h2>T</h2><p>x <a href="https://example.com" target="_blank">l</a></p><ul><li>a</li></ul><ol><li>b</li></ol>' +
      '<blockquote>q</blockquote><figure><img src="https://x.test/a.jpg" alt="alt"><figcaption>c</figcaption></figure>';
    const clean = sanitizeArticleHtml(html);
    for (const part of ["<h2>T</h2>", "<ul><li>a</li></ul>", "<ol><li>b</li></ol>", "<blockquote>q</blockquote>", "<figcaption>c</figcaption>", 'alt="alt"']) {
      expect(clean).toContain(part);
    }
  });
  it("adds rel to links and allows same-site and base64 raster images", () => {
    const clean = sanitizeArticleHtml('<a href="https://e.com">x</a><img src="/uploads/editorial/a.jpg"><img src="data:image/png;base64,AAAA">');
    expect(clean).toContain('rel="noopener noreferrer"');
    expect(clean).toContain('src="/uploads/editorial/a.jpg"');
    expect(clean).toContain("data:image/png;base64,AAAA");
  });
  it("filters style to a safe allowlist", () => {
    const clean = sanitizeArticleHtml('<p style="text-align:center; position:fixed; background:url(x)">a</p><p style="color:red">b</p>');
    expect(clean).toContain('style="text-align:center"');
    expect(clean).toContain('style="color:red"');
    expect(clean).not.toMatch(/position|url\(/);
  });
});

describe("reading stats", () => {
  it("counts readable words, not markup", () => {
    expect(readingStats("<p>one two <strong>three</strong></p>").wordCount).toBe(3);
    expect(readingStats(renderableHtml(JSON.stringify(blocks))).wordCount).toBeGreaterThan(5);
  });
});
