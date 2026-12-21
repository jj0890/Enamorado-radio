// Article bodies are stored as HTML. Drafts saved by the short-lived BlockNote-JSON
// editor (Oct 2026) are JSON block arrays; this module recognises and converts them.

export interface BlockNoteBlock {
  id?: string;
  type: string;
  props?: Record<string, any>;
  content?: unknown;
  children?: BlockNoteBlock[];
}

export type ClassifiedContent =
  | { kind: "empty" }
  | { kind: "html"; html: string }
  | { kind: "blocks"; blocks: BlockNoteBlock[] }
  | { kind: "invalid" };

export function classifyContent(raw: string | null | undefined): ClassifiedContent {
  const text = (raw ?? "").trim();
  if (!text) return { kind: "empty" };
  if (text.startsWith("[") || text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.every(b => b && typeof b === "object" && typeof b.type === "string")) {
        return { kind: "blocks", blocks: parsed as BlockNoteBlock[] };
      }
    } catch {
      // fall through
    }
    return { kind: "invalid" };
  }
  return { kind: "html", html: text };
}

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

function inline(content: unknown): string {
  if (typeof content === "string") return esc(content);
  if (!Array.isArray(content)) return "";
  return content
    .map((node: any) => {
      if (!node) return "";
      if (node.type === "link") {
        return `<a href="${esc(node.href)}">${inline(node.content)}</a>`;
      }
      let out = esc(node.text).replace(/\n/g, "<br>");
      const s = node.styles ?? {};
      if (s.code) out = `<code>${out}</code>`;
      if (s.bold) out = `<strong>${out}</strong>`;
      if (s.italic) out = `<em>${out}</em>`;
      if (s.underline) out = `<u>${out}</u>`;
      if (s.strike) out = `<s>${out}</s>`;
      return out;
    })
    .join("");
}

const alignStyle = (props?: Record<string, any>) => {
  const a = props?.textAlignment;
  return a && a !== "left" ? ` style="text-align:${esc(a)}"` : "";
};

function plain(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((n: any) => (n?.type === "link" ? plain(n.content) : n?.text ?? "")).join("");
}

function renderTable(content: any): string {
  const rows = content?.rows;
  if (!Array.isArray(rows)) return "";
  const body = rows
    .map((row: any) => {
      const cells = (row?.cells ?? [])
        .map((cell: any) => `<td>${inline(Array.isArray(cell) ? cell : cell?.content)}</td>`)
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");
  return `<table><tbody>${body}</tbody></table>`;
}

function renderBlock(b: BlockNoteBlock): string {
  const kids = b.children?.length ? renderBlocks(b.children) : "";
  switch (b.type) {
    case "paragraph": {
      const text = inline(b.content);
      return (text ? `<p${alignStyle(b.props)}>${text}</p>` : "") + kids;
    }
    case "heading": {
      const level = Math.min(Math.max(Number(b.props?.level) || 1, 1), 6);
      return `<h${level}${alignStyle(b.props)}>${inline(b.content)}</h${level}>${kids}`;
    }
    case "quote":
      return `<blockquote><p>${inline(b.content)}</p></blockquote>${kids}`;
    case "codeBlock":
      return `<pre><code>${esc(plain(b.content))}</code></pre>${kids}`;
    case "divider":
      return `<hr>${kids}`;
    case "image": {
      const url = b.props?.url;
      if (!url) return kids;
      const img = `<img src="${esc(url)}" alt="${esc(b.props?.caption || b.props?.name || "")}">`;
      return (b.props?.caption
        ? `<figure>${img}<figcaption>${esc(b.props.caption)}</figcaption></figure>`
        : img) + kids;
    }
    case "video":
    case "audio":
    case "file": {
      const url = b.props?.url;
      if (!url) return kids;
      return `<p><a href="${esc(url)}">${esc(b.props?.name || b.props?.caption || url)}</a></p>${kids}`;
    }
    case "table":
      return renderTable(b.content) + kids;
    default: {
      const text = inline(b.content);
      return (text ? `<p>${text}</p>` : "") + kids;
    }
  }
}

const LIST_TYPES = new Set(["bulletListItem", "numberedListItem", "checkListItem"]);

function renderBlocks(blocks: BlockNoteBlock[]): string {
  let out = "";
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (LIST_TYPES.has(b.type)) {
      const tag = b.type === "numberedListItem" ? "ol" : "ul";
      let items = "";
      while (i < blocks.length && blocks[i].type === b.type) {
        const item = blocks[i];
        const box = item.type === "checkListItem" ? (item.props?.checked ? "\u2611 " : "\u2610 ") : "";
        items += `<li>${box}${inline(item.content)}${item.children?.length ? renderBlocks(item.children) : ""}</li>`;
        i++;
      }
      out += `<${tag}>${items}</${tag}>`;
    } else {
      out += renderBlock(b);
      i++;
    }
  }
  return out;
}

export function blocksToHtml(blocks: BlockNoteBlock[]): string {
  return renderBlocks(blocks);
}
