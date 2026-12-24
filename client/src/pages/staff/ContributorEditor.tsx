import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, useRoute } from "wouter";
import { ArrowLeft, Eye, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BlockEditor } from "@/components/editor/BlockEditor";
import { DraftNotices, FeedbackList } from "@/components/editorial/DraftNotices";
import { MediaTab, PreviewModal, RevisionsTab } from "@/pages/admin/EditorialProjectEditor";
import { useProjectDraft } from "@/hooks/useProjectDraft";
import { useToast } from "@/hooks/use-toast";
import { renderableHtml } from "@shared/sanitizeHtml";
import { STATUS_META, writerCanEdit, type WorkflowStatus } from "@shared/workflow";

const CREDIT_ROLES = ["photographer", "illustrator", "stylist", "mua", "wardrobe", "location"];
const list = (value: string) => value.split(",").map(s => s.trim()).filter(Boolean);
const card = "bg-white border border-gray-200 rounded-xl p-5 space-y-4";

/** Writing screen for contributors: the article, its images and credits, and submitting it. */
export default function ContributorEditor() {
  const [, params] = useRoute("/admin/editorial/projects/:id");
  const projectId = Number(params?.id) || null;
  const draft = useProjectDraft(projectId, { title: "", status: "planning", images: [], imageCaptions: {} });
  const { form, update } = draft;
  const { toast } = useToast();
  const [preview, setPreview] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const status = form.status as WorkflowStatus;
  const editable = writerCanEdit(status);
  const failed = (title: string) => (e: Error) => toast({ title, description: e.message, variant: "destructive" });

  const save = useMutation({ mutationFn: () => draft.save(), onSuccess: () => toast({ title: "Saved" }), onError: failed("Not saved") });
  const move = useMutation({
    mutationFn: (to: string) => draft.transition(to),
    onSuccess: (p) => toast({ title: p.status === "in-review" ? "Sent to the editors" : STATUS_META[p.status as WorkflowStatus].label }),
    onError: failed("Not sent"),
  });
  const saveQuietly = () => { draft.save().catch(failed("Not saved")); };

  if (draft.error) {
    return (
      <main className="p-8 text-center space-y-3">
        <p role="alert">{(draft.error as Error).message}</p>
        <Link href="/admin"><span className="underline cursor-pointer">Back to your work</span></Link>
      </main>
    );
  }
  if (draft.isLoading || !form.version) return <p className="p-8 text-center text-sm text-gray-400">Loading…</p>;

  const field = (key: string, label: string, props: Record<string, any> = {}) => (
    <div>
      <Label htmlFor={`f-${key}`}>{label}</Label>
      <Input id={`f-${key}`} value={(form as any)[key] ?? ""} disabled={!editable} onChange={e => update({ [key]: e.target.value })} {...props} />
    </div>
  );

  return (
    <main className="min-h-screen bg-[#FEFCF9] pb-44">
      <header className="sticky top-0 z-30 bg-white border-b border-gray-200">
        <div className="max-w-3xl mx-auto px-4 py-2 min-h-14 flex flex-wrap items-center gap-2">
          <Link href="/admin"><span className="inline-flex items-center gap-1 text-sm text-gray-500 whitespace-nowrap hover:text-navy cursor-pointer"><ArrowLeft className="w-4 h-4" /> Your work</span></Link>
          <span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS_META[status]?.chip}`}>{STATUS_META[status]?.label}</span>
          <span className="flex-1" />
          {draft.dirty && <span data-testid="unsaved" className="text-xs text-amber-600">Unsaved changes</span>}
          <Button size="sm" variant="ghost" onClick={() => setPreview(true)} aria-label="Preview"><Eye className="w-4 h-4 sm:mr-1" /><span className="hidden sm:inline">Preview</span></Button>
          {editable && (
            <>
              <Button size="sm" variant="outline" onClick={() => save.mutate()} disabled={save.isPending || !draft.dirty} aria-label="Save">
                <Save className="w-4 h-4 sm:mr-1" /><span className="hidden sm:inline">{save.isPending ? "Saving…" : "Save"}</span>
              </Button>
              <Button size="sm" className="bg-navy" onClick={() => move.mutate("in-review")} disabled={move.isPending || save.isPending}>
                Send for review
              </Button>
            </>
          )}
          {status === "in-review" && (
            <Button size="sm" variant="outline" onClick={() => move.mutate("in-progress")} disabled={move.isPending}>Take it back</Button>
          )}
        </div>
      </header>

      <PreviewModal project={form as any} open={preview} onClose={() => setPreview(false)} />

      <div className="max-w-3xl mx-auto px-4 py-6 space-y-5">
        <DraftNotices draft={draft} />
        <FeedbackList feedback={form.reviewFeedback} />
        {!editable && (
          <p role="status" className="text-sm bg-amber-50 border border-amber-200 rounded-lg p-3">
            {status === "published" || status === "featured"
              ? "This is published. Ask an editor if something needs correcting."
              : "This is with the editors, so it can't be changed right now."}
          </p>
        )}

        <div className={card}>
          <Input aria-label="Title" value={form.title ?? ""} disabled={!editable} onChange={e => update({ title: e.target.value })}
            className="text-2xl font-bold border-0 border-b rounded-none px-0" placeholder="Title" />
          <div>
            <Label htmlFor="f-description">Standfirst (shown in listings)</Label>
            <Textarea id="f-description" rows={2} value={form.description ?? ""} disabled={!editable} onChange={e => update({ description: e.target.value })} />
          </div>
          <p className="text-xs text-gray-500">By {form.author || draft.me?.displayName}{form.wordCount ? ` · ${form.wordCount} words` : ""}</p>
          {form.type === "interview" && (
            <div className="grid sm:grid-cols-2 gap-3">
              {field("interviewee", "Who you interviewed")}
              {field("intervieweeRole", "Their role")}
            </div>
          )}
        </div>

        {editable ? (
          <div className="bg-white border border-gray-200 rounded-xl p-2">
            <BlockEditor key={draft.editorKey} content={form.content || ""} onChange={content => update({ content })} projectId={projectId} />
          </div>
        ) : (
          <article className="bg-white border border-gray-200 rounded-xl p-5 prose max-w-none"
            dangerouslySetInnerHTML={{ __html: renderableHtml(form.content) || "<p><em>No text yet.</em></p>" }} />
        )}

        {editable && (
          <div className={card}>
            <h2 className="font-semibold">Images</h2>
            <p className="text-sm text-gray-500">The cover and gallery. Images inside the article are added from the editor above.</p>
            <MediaTab projectId={projectId} coverImage={form.coverImage || ""} images={form.images || []} imageCaptions={form.imageCaptions || {}}
              onCoverChange={coverImage => update({ coverImage })} onGalleryChange={images => update({ images })}
              onCaptionsChange={imageCaptions => update({ imageCaptions })} onSave={saveQuietly} />
          </div>
        )}

        <div className={card}>
          <h2 className="font-semibold">Credits and links</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {CREDIT_ROLES.map(role => (
              <div key={role}>
                <Label htmlFor={`c-${role}`} className="capitalize">{role === "mua" ? "Makeup" : role}</Label>
                <Input id={`c-${role}`} disabled={!editable} value={(form.credits as any)?.[role] ?? ""}
                  onChange={e => update({ credits: { ...(form.credits || {}), [role]: e.target.value } })} />
              </div>
            ))}
          </div>
          {field("externalUrl", "Already published elsewhere? Link to it (readers are sent there)", { type: "url", placeholder: "https://…" })}
          <div>
            <Label htmlFor="f-tags">Tags, separated by commas</Label>
            <Input id="f-tags" disabled={!editable} key={draft.editorKey} defaultValue={(form.tags || []).join(", ")} onChange={e => update({ tags: list(e.target.value) })} />
          </div>
        </div>

        <div>
          <Button variant="ghost" size="sm" onClick={() => setShowHistory(v => !v)}>{showHistory ? "Hide" : "Show"} earlier versions</Button>
          {showHistory && projectId && (
            <div className="mt-3">
              <RevisionsTab projectId={projectId} beforeRestore={() => draft.save()} onRestore={() => draft.reload()} />
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
