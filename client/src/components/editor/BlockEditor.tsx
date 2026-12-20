import { useEffect, useRef } from "react";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";

interface BlockEditorProps {
  /** Stored article body. HTML is canonical; legacy BlockNote JSON is converted on load. */
  content: string;
  /** Called with HTML whenever the author edits. Never called just from loading. */
  onChange: (html: string) => void;
  placeholder?: string;
  projectId?: number | null;
}

async function uploadFile(file: File): Promise<string> {
  const form = new FormData();
  form.append("files", file);
  const res = await fetch("/api/editorial/media/upload", {
    method: "POST",
    credentials: "include",
    body: form,
  });
  if (!res.ok) throw new Error("Upload failed");
  const data = await res.json();
  const url = data.uploaded?.[0]?.url;
  if (!url) throw new Error("No URL returned");
  return url;
}

type Parsed =
  | { kind: "empty" }
  | { kind: "html"; html: string }
  | { kind: "blocks"; blocks: unknown[] }
  | { kind: "invalid" };

function classify(raw: string): Parsed {
  const text = (raw ?? "").trim();
  if (!text) return { kind: "empty" };
  if (text.startsWith("[") || text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return { kind: "blocks", blocks: parsed };
    } catch {
      // Looks like JSON but isn't valid: refuse to load rather than overwrite it
    }
    return { kind: "invalid" };
  }
  return { kind: "html", html: text };
}

export function BlockEditor({ content, onChange, placeholder }: BlockEditorProps) {
  const parsed = useRef(classify(content)).current;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const ready = useRef(parsed.kind === "empty");

  const editor = useCreateBlockNote({
    uploadFile,
    placeholders: { default: placeholder ?? "Write something… or type / for blocks" },
  });

  // Load existing content once, without emitting a change
  useEffect(() => {
    if (parsed.kind === "empty" || parsed.kind === "invalid") return;
    const blocks =
      parsed.kind === "blocks"
        ? (parsed.blocks as any[])
        : editor.tryParseHTMLToBlocks(parsed.html);
    if (blocks.length) editor.replaceBlocks(editor.document, blocks as any);
    // BlockNote fires onChange from replaceBlocks; let that pass before listening
    const t = setTimeout(() => { ready.current = true; }, 0);
    return () => clearTimeout(t);
  }, [editor, parsed]);

  useEffect(() => {
    if (parsed.kind === "invalid") return;
    return editor.onChange(() => {
      if (!ready.current) return;
      onChangeRef.current(editor.blocksToHTMLLossy(editor.document));
    });
  }, [editor, parsed]);

  if (parsed.kind === "invalid") {
    return (
      <div className="border border-red-300 bg-red-50 rounded-md p-4 font-mono text-xs text-red-700">
        This article's saved body could not be read, so the editor is disabled to avoid
        overwriting it. Restore an earlier revision or fix the content in the database.
      </div>
    );
  }

  return (
    <div className="min-h-[480px] rounded-md overflow-hidden">
      <BlockNoteView editor={editor} theme="light" className="blocknote-editorial" />
    </div>
  );
}

export default BlockEditor;
