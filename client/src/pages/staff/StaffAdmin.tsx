import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import AdminShell from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { staffApi, whoamiQuery } from "@/lib/staffApi";

interface Account {
  id: number; username: string; displayName: string; email: string | null;
  role: string; radioRole: string | null; status: "active" | "invited" | "deactivated";
}
interface SetupLink { path: string; purpose: "invite" | "reset"; expiresInHours: number }

const ROLES = [
  { value: "contributor", label: "Contributor", can: "Writes assigned articles and submits them for review" },
  { value: "editor", label: "Editor", can: "Assigns, reviews, schedules and publishes" },
  { value: "admin", label: "Administrator", can: "Everything: accounts, newsroom and station" },
  { value: "viewer", label: "None (radio only)", can: "No newsroom access. Give them a radio role" },
];
const RADIO_ROLES = [
  { value: "", label: "None", can: "" },
  { value: "producer", label: "Producer", can: "Runs programmes and the timetable, approves and publishes recordings" },
  { value: "dj", label: "DJ", can: "Submits recordings for their own programmes" },
];
const select = "border border-gray-200 rounded-md px-2 py-1.5 text-sm bg-white";

export default function StaffAdmin() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: me } = useQuery(whoamiQuery);
  const { data: accounts = [], error } = useQuery<Account[]>({
    queryKey: ["/api/staff"], queryFn: () => staffApi("GET", "/api/staff"),
  });
  const [form, setForm] = useState({ displayName: "", username: "", email: "", role: "contributor", radioRole: "" });
  const [link, setLink] = useState<{ name: string; url: string; hours: number; purpose: string } | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["/api/staff"] });
  const failed = (e: Error) => toast({ title: e.message, variant: "destructive" });
  const show = (name: string, l: SetupLink) =>
    setLink({ name, url: window.location.origin + l.path, hours: l.expiresInHours, purpose: l.purpose });

  const invite = useMutation({
    mutationFn: () => staffApi<{ account: Account; link: SetupLink }>("POST", "/api/staff", { ...form, email: form.email || null, radioRole: form.radioRole || null }),
    onSuccess: ({ account, link }) => {
      setForm({ displayName: "", username: "", email: "", role: "contributor", radioRole: "" });
      show(account.displayName, link);
      refresh();
    },
    onError: failed,
  });
  const update = useMutation({
    mutationFn: ({ id, ...changes }: { id: number; role?: string; radioRole?: string | null; active?: boolean }) => staffApi("PATCH", `/api/staff/${id}`, changes),
    onSuccess: () => { toast({ title: "Account updated" }); refresh(); },
    onError: failed,
  });
  const newLink = useMutation({
    mutationFn: async (a: Account) => ({ a, l: await staffApi<SetupLink>("POST", `/api/staff/${a.id}/link`) }),
    onSuccess: ({ a, l }) => show(a.displayName, l),
    onError: failed,
  });

  return (
    <AdminShell title="Staff" subtitle="Who can sign in, and what they can do" breadcrumbs={[{ label: "Staff" }]}>
      {link && (
        <div role="status" className="mb-6 border border-amber-300 bg-amber-50 rounded-lg p-4 space-y-2">
          <p className="font-semibold text-sm">
            {link.purpose === "invite" ? "Invitation" : "Password reset"} link for {link.name}
          </p>
          <p className="text-sm text-gray-600">
            Send this to them privately. It works once, expires in {link.hours} hours, and won't be shown again.
          </p>
          <div className="flex gap-2">
            <Input readOnly value={link.url} onFocus={e => e.target.select()} className="font-mono text-xs bg-white" aria-label="Setup link" />
            <Button size="sm" onClick={() => navigator.clipboard.writeText(link.url).then(() => toast({ title: "Link copied" }))}>Copy</Button>
            <Button size="sm" variant="ghost" onClick={() => setLink(null)}>Done</Button>
          </div>
        </div>
      )}

      <form
        onSubmit={e => { e.preventDefault(); invite.mutate(); }}
        className="mb-8 bg-white border border-gray-200 rounded-lg p-4 grid gap-3 md:grid-cols-3 lg:grid-cols-6 items-end"
      >
        <div><Label htmlFor="s-name">Name (byline)</Label><Input id="s-name" required value={form.displayName} onChange={e => setForm({ ...form, displayName: e.target.value })} /></div>
        <div><Label htmlFor="s-user">Username</Label><Input id="s-user" required value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} /></div>
        <div><Label htmlFor="s-email">Email (private)</Label><Input id="s-email" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></div>
        <div>
          <Label htmlFor="s-role">Newsroom role</Label>
          <select id="s-role" className={`${select} w-full h-10`} value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>
            {ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="s-radio">Radio role</Label>
          <select id="s-radio" className={`${select} w-full h-10`} value={form.radioRole} onChange={e => setForm({ ...form, radioRole: e.target.value })}>
            {RADIO_ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>
        <Button type="submit" disabled={invite.isPending} className="bg-navy">{invite.isPending ? "Creating…" : "Invite"}</Button>
        <p className="md:col-span-3 lg:col-span-6 text-xs text-gray-500">
          {[ROLES.find(r => r.value === form.role)?.can, RADIO_ROLES.find(r => r.value === form.radioRole)?.can].filter(Boolean).join(". ")}.
        </p>
      </form>

      {error && <p role="alert" className="text-red-600 text-sm">{(error as Error).message}</p>}
      <div className="bg-white border border-gray-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-gray-500 border-b">
            <tr><th className="p-3">Name</th><th className="p-3">Email</th><th className="p-3">Newsroom</th><th className="p-3">Radio</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr>
          </thead>
          <tbody>
            {accounts.map(a => {
              const self = a.id === me?.id;
              return (
                <tr key={a.id} className="border-b last:border-0" data-testid={`staff-${a.username}`}>
                  <td className="p-3"><span className="font-medium">{a.displayName}</span><br /><span className="text-gray-400 font-mono text-xs">{a.username}{self && " · you"}</span></td>
                  <td className="p-3 text-gray-500">{a.email || "—"}</td>
                  <td className="p-3">
                    <select className={select} aria-label={`Role for ${a.username}`} value={a.role} disabled={self}
                      onChange={e => update.mutate({ id: a.id, role: e.target.value })}>
                      {ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </select>
                  </td>
                  <td className="p-3">
                    <select className={select} aria-label={`Radio role for ${a.username}`} value={a.radioRole ?? ""}
                      onChange={e => update.mutate({ id: a.id, radioRole: e.target.value || null })}>
                      {RADIO_ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </select>
                  </td>
                  <td className="p-3"><Badge variant={a.status === "active" ? "default" : "outline"}>{a.status}</Badge></td>
                  <td className="p-3 text-right whitespace-nowrap">
                    {a.status !== "deactivated" && !self && (
                      <Button size="sm" variant="outline" className="mr-2" onClick={() => newLink.mutate(a)}>
                        {a.status === "invited" ? "New invite link" : "Reset password"}
                      </Button>
                    )}
                    {!self && (
                      <Button size="sm" variant={a.status === "deactivated" ? "outline" : "ghost"}
                        className={a.status === "deactivated" ? "" : "text-red-600"}
                        onClick={() => {
                          const turningOff = a.status !== "deactivated";
                          if (turningOff && !window.confirm(`Deactivate ${a.displayName}? They are signed out immediately. Their published work and byline stay.`)) return;
                          update.mutate({ id: a.id, active: !turningOff });
                        }}>
                        {a.status === "deactivated" ? "Reactivate" : "Deactivate"}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
