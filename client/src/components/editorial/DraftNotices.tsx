import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import type { ProjectDraft } from "@/hooks/useProjectDraft";

const time = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

/** The two situations where writing could otherwise be lost. */
export function DraftNotices({ draft }: { draft: ProjectDraft }) {
  const { toast } = useToast();
  const failed = (e: Error) => toast({ title: e.message, variant: "destructive" });

  return (
    <>
      {draft.conflict && (
        <div role="alert" data-testid="conflict-notice" className="mb-4 border border-red-300 bg-red-50 rounded-lg p-4 space-y-2">
          <p className="font-semibold text-sm text-red-800">
            {draft.conflict.savedBy ? `${draft.conflict.savedBy} saved` : "Someone else saved"} this article while you were working on it
          </p>
          <p className="text-sm text-gray-700">
            Nothing has been overwritten, and your writing is still on this screen. Choose which version to continue with.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={draft.takeTheirs} className="bg-navy">Show their version (keep mine aside)</Button>
            <Button size="sm" variant="outline" onClick={() => draft.keepMine().catch(failed)}>Save mine over theirs</Button>
          </div>
        </div>
      )}
      {draft.backup && !draft.conflict && (
        <div role="status" data-testid="backup-notice" className="mb-4 border border-amber-300 bg-amber-50 rounded-lg p-4 flex flex-wrap items-center gap-3">
          <p className="text-sm text-gray-700 flex-1">You have unsaved writing from {time(draft.backup.savedAt)}.</p>
          <Button size="sm" onClick={draft.restoreBackup} className="bg-navy">Bring it back</Button>
          <Button size="sm" variant="ghost" onClick={draft.discardBackup}>Discard it</Button>
        </div>
      )}
    </>
  );
}

export function FeedbackList({ feedback }: { feedback?: { by: string; at: string; message: string }[] | null }) {
  if (!feedback?.length) return null;
  return (
    <section data-testid="review-feedback" className="mb-4 border border-red-200 bg-white rounded-lg p-4">
      <h2 className="font-mono text-xs uppercase tracking-widest text-red-700 mb-2">Editor feedback (private)</h2>
      <ul className="space-y-3">
        {[...feedback].reverse().map(f => (
          <li key={f.at} className="text-sm">
            <p className="whitespace-pre-wrap text-gray-800">{f.message}</p>
            <p className="text-xs text-gray-400 mt-0.5">{f.by} · {time(f.at)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
