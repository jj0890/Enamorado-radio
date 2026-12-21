import { useEffect, useMemo, useRef } from "react";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import { classifyContent } from "@shared/articleContent";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";

interface BlockEditorProps {
  /** Stored article body. HTML is canonical; legacy BlockNote JSON is converted on load. */
  content: string;
  /** Called with HTML only after the author actually changes the document. */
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

export function BlockEditor({ content, onChange, placeholder }: BlockEditorProps) {
  // Classified once: later prop changes (our own onChange echoing back) must not reload the editor
  const parsed = useMemo(() => classifyContent(content), []); // eslint-disable-line react-hooks/exhaustive-deps
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Initialization guard. While loading, every event is ignored. Afterwards an event
  // is ignored only while the document still equals what was loaded and the author
  // has not yet emitted anything, so undoing back to the loaded state still propagates.
  const loading = useRef(true);
  const baseline = useRef<string | null>(null);
  const emitted = useRef(false);

  const editor = useCreateBlockNote({
    uploadFile,
    placeholders: { default: placeholder ?? "Write something… or type / for blocks" },
  });

  useEffect(() => {
    if (parsed.kind === "invalid") return;
    loading.current = true;
    if (parsed.kind === "blocks" || parsed.kind === "html") {
      const blocks =
        parsed.kind === "blocks" ? (parsed.blocks as any[]) : editor.tryParseHTMLToBlocks(parsed.html);
      if (blocks.length) editor.replaceBlocks(editor.document, blocks as any);
    }
    baseline.current = editor.blocksToHTMLLossy(editor.document);
    emitted.current = false;
    loading.current = false;
  }, [editor, parsed]);

  useEffect(() => {
    if (parsed.kind === "invalid") return;
    return editor.onChange(() => {
      if (loading.current) return;
      const html = editor.blocksToHTMLLossy(editor.document);
      if (!emitted.current && html === baseline.current) return;
      emitted.current = true;
      onChangeRef.current(html);
    });
  }, [editor, parsed]);

  if (parsed.kind === "invalid") {
    return (
      <div className="border border-red-300 bg-red-50 rounded-md p-4 font-mono text-xs text-red-700">
        This article's saved body could not be read, so the editor is disabled to avoid
        overwriting it. Restore an earlier revision from the Revisions tab.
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
