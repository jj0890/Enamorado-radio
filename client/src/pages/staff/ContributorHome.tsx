import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import NotificationBell from "@/components/staff/NotificationBell";
import { useToast } from "@/hooks/use-toast";
import { staffApi, whoamiQuery } from "@/lib/staffApi";
import { STATUS_META, type WorkflowStatus } from "@shared/workflow";

interface Piece { id: number; title: string; type: string; status: WorkflowStatus; dueDate?: string; updatedAt: string }

const GROUPS: { title: string; statuses: WorkflowStatus[] }[] = [
  { title: "Needs your changes", statuses: ["changes-requested"] },
  { title: "Your drafts and assignments", statuses: ["planning", "in-progress"] },
  { title: "With the editors", statuses: ["in-review", "copy-edit", "ready"] },
  { title: "Published", statuses: ["published", "featured"] },
];

export default function ContributorHome({ onLogout }: { onLogout: () => void }) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { data: me } = useQuery(whoamiQuery);
  const { data: pieces = [], isLoading, error } = useQuery<Piece[]>({
    queryKey: ["/api/editorial/projects"],
    queryFn: () => staffApi("GET", "/api/editorial/projects"),
    refetchOnMount: "always",
    refetchInterval: 30_000,
  });
  const [title, setTitle] = useState("");
  const [type, setType] = useState("essay");

  const create = useMutation({
    mutationFn: () => staffApi("POST", "/api/editorial/projects", { title, type }),
    onSuccess: (p: Piece) => setLocation(`/admin/editorial/projects/${p.id}`),
    onError: (e: Error) => toast({ title: e.message, variant: "destructive" }),
  });

  return (
    <main className="min-h-screen bg-[#FEFCF9] pb-44">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between">
          <span className="font-mono font-bold text-navy tracking-wider">ENAMORADO · WRITING</span>
          <div className="flex items-center gap-2">
            <NotificationBell />
            {me?.radioRole && <Button asChild variant="ghost" size="sm"><Link href="/admin/radio">Radio</Link></Button>}
            <Button asChild variant="ghost" size="sm"><Link href="/admin/account">My account</Link></Button>
            <Button variant="ghost" size="sm" onClick={onLogout}>Sign out</Button>
          </div>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 py-8 space-y-8">
        <h1 className="text-2xl font-bold font-mono">Hi {me?.displayName}</h1>

        <form onSubmit={e => { e.preventDefault(); create.mutate(); }} className="bg-white border border-gray-200 rounded-xl p-4 flex flex-wrap gap-2">
          <Input aria-label="Title of the new piece" placeholder="Title of a new piece" value={title} onChange={e => setTitle(e.target.value)} className="flex-1 min-w-52" />
          <select aria-label="Type" value={type} onChange={e => setType(e.target.value)} className="border border-gray-200 rounded-md px-2 text-sm bg-white">
            <option value="essay">Essay</option>
            <option value="interview">Interview</option>
            <option value="community-spotlight">Community spotlight</option>
            <option value="photoshoot">Photoshoot</option>
          </select>
          <Button type="submit" className="bg-navy" disabled={!title.trim() || create.isPending}>Start draft</Button>
        </form>

        {error && <p role="alert" className="text-sm text-red-600">{(error as Error).message}</p>}
        {isLoading ? <p className="text-sm text-gray-400">Loading…</p> : pieces.length === 0 ? (
          <p className="text-sm text-gray-500 border border-dashed rounded-xl p-8 text-center">Nothing here yet. Start a draft above, or wait for an editor to assign you a piece.</p>
        ) : GROUPS.map(group => {
          const rows = pieces.filter(p => group.statuses.includes(p.status));
          if (!rows.length) return null;
          return (
            <section key={group.title}>
              <h2 className="font-mono text-xs uppercase tracking-widest text-gray-500 mb-2">{group.title} ({rows.length})</h2>
              <ul className="space-y-2">
                {rows.map(p => (
                  <li key={p.id}>
                    <Link href={`/admin/editorial/projects/${p.id}`}>
                      <div className="bg-white border border-gray-100 hover:border-navy rounded-xl px-4 py-3 flex items-center gap-3 cursor-pointer">
                        <span className="flex-1 min-w-0 truncate font-medium">{p.title}</span>
                        {p.dueDate && <span className="text-xs text-gray-400">due {new Date(p.dueDate).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</span>}
                        <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_META[p.status]?.chip}`}>{STATUS_META[p.status]?.label}</span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </main>
  );
}
