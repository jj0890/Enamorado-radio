import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { staffApi, whoamiQuery } from "@/lib/staffApi";

type Project = Record<string, any>;
type Changes = Record<string, any>;

export interface Conflict { current: Project; savedBy: string | null }
export interface Backup { changes: Changes; savedAt: string }

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const readBackup = (key: string): Backup | null => {
  try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return null; }
};

/**
 * Editing state for one article.
 *
 * - Only fields the writer touched are sent, along with the version they were edited from.
 * - Unsaved fields are mirrored to localStorage, so a closed tab or crash loses nothing.
 * - A newer version on the server never replaces unsaved writing; it raises a conflict.
 */
export function useProjectDraft(projectId: number | null, defaults: Project) {
  const queryClient = useQueryClient();
  const { data: me } = useQuery(whoamiQuery);
  const queryKey = [`/api/editorial/projects/${projectId}`];
  const { data: server, isLoading, error } = useQuery<Project>({
    queryKey,
    queryFn: () => staffApi("GET", queryKey[0]),
    enabled: !!projectId,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 20_000, // notice other people's saves before writing over them
  });

  const [form, setForm] = useState<Project>(defaults);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [editorKey, setEditorKey] = useState(0); // remounts the body editor when the text is replaced

  const formRef = useRef(form);
  const changes = useRef<Changes>({});
  const version = useRef<number | null>(null);
  const storageKey = projectId && me?.user ? `enamorado-draft:${me.user}:${projectId}` : null;

  const show = (next: Project) => { formRef.current = next; setForm(next); };
  const track = () => {
    const pending = Object.keys(changes.current).length > 0;
    setDirty(pending);
    if (!storageKey) return;
    try {
      if (pending) localStorage.setItem(storageKey, JSON.stringify({ changes: changes.current, savedAt: new Date().toISOString() }));
      else localStorage.removeItem(storageKey);
    } catch { /* storage full or blocked: the beforeunload warning still applies */ }
  };

  /** Take the server's copy wholesale. */
  const load = (project: Project) => {
    changes.current = {};
    version.current = project.version;
    show(project);
    setDirty(false);
    setConflict(null);
    setEditorKey(k => k + 1);
  };
  /** Adopt a saved result, keeping anything typed while the request was in flight. */
  const adopt = (project: Project) => {
    version.current = project.version;
    show({ ...project, ...changes.current });
    track();
    queryClient.setQueryData(queryKey, project);
    queryClient.invalidateQueries({ queryKey: ["/api/editorial/projects"] });
    queryClient.invalidateQueries({ queryKey: [`/api/editorial/projects/${project.id}/revisions`] });
  };

  useEffect(() => {
    if (!server) return;
    if (version.current === null) return load(server);
    if (server.version === version.current) return;
    if (Object.keys(changes.current).length) setConflict({ current: server, savedBy: null });
    else load(server);
  }, [server]); // eslint-disable-line react-hooks/exhaustive-deps

  // Offer writing that was never saved, once, when the article opens
  useEffect(() => {
    if (!storageKey || !server) return;
    const stored = readBackup(storageKey);
    if (!stored) return;
    if (Object.entries(stored.changes).every(([k, v]) => same(server[k], v))) localStorage.removeItem(storageKey);
    else if (!Object.keys(changes.current).length) setBackup(stored);
  }, [storageKey, !!server]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = useCallback((patch: Changes) => {
    for (const [key, value] of Object.entries(patch)) {
      if (!same(formRef.current[key], value)) changes.current[key] = value === undefined ? null : value;
    }
    show({ ...formRef.current, ...patch });
    track();
  }, [storageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleStale = (e: any) => {
    if (e.status === 409 && e.data?.current) setConflict({ current: e.data.current, savedBy: e.data.savedBy ?? null });
  };

  /** Saves what changed. Resolves with the new project; rejects with the server's message. */
  async function save(): Promise<Project> {
    if (!projectId) {
      setSaving(true);
      try {
        const created = await staffApi("POST", "/api/editorial/projects", formRef.current);
        changes.current = {};
        queryClient.invalidateQueries({ queryKey: ["/api/editorial/projects"] });
        return created;
      } finally {
        setSaving(false);
      }
    }
    if (!Object.keys(changes.current).length) return formRef.current;
    setSaving(true);
    const sent = { ...changes.current };
    try {
      const saved = await staffApi("PATCH", queryKey[0], { ...sent, version: version.current });
      for (const [key, value] of Object.entries(sent)) {
        if (same(changes.current[key], value)) delete changes.current[key];
      }
      setConflict(null);
      adopt(saved);
      return saved;
    } catch (e) {
      handleStale(e);
      throw e;
    } finally {
      setSaving(false);
    }
  }

  /** Saves first, so the status never moves ahead of what is on screen. */
  async function transition(status: string, feedback?: string) {
    if (Object.keys(changes.current).length) await save();
    try {
      const moved = await staffApi("PATCH", `${queryKey[0]}/status`, { status, feedback, version: version.current });
      adopt(moved);
      return moved;
    } catch (e) {
      handleStale(e);
      throw e;
    }
  }

  async function reload() {
    load(await staffApi("GET", queryKey[0]));
    queryClient.invalidateQueries({ queryKey: [`/api/editorial/projects/${projectId}/revisions`] });
  }

  return {
    form, update, dirty, saving, save, transition, reload, editorKey, isLoading, error, me,
    conflict,
    /** Write my changed fields over the newer version. */
    keepMine: () => {
      if (!conflict) return Promise.resolve(formRef.current);
      version.current = conflict.current.version;
      setConflict(null);
      return save();
    },
    /** Show the newer version; my writing stays available to bring back. */
    takeTheirs: () => {
      if (!conflict) return;
      if (Object.keys(changes.current).length) setBackup({ changes: { ...changes.current }, savedAt: new Date().toISOString() });
      load(conflict.current);
    },
    backup,
    restoreBackup: () => {
      if (!backup) return;
      update(backup.changes);
      setBackup(null);
      setEditorKey(k => k + 1);
    },
    discardBackup: () => {
      setBackup(null);
      if (storageKey && !Object.keys(changes.current).length) localStorage.removeItem(storageKey);
    },
  };
}

export type ProjectDraft = ReturnType<typeof useProjectDraft>;
