import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { staffApi } from "@/lib/staffApi";

const empty = { displayName: "", bio: "", avatarUrl: "", email: "" };

export default function MyAccount() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data } = useQuery<any>({ queryKey: ["/api/staff/me"], queryFn: () => staffApi("GET", "/api/staff/me") });
  const [profile, setProfile] = useState(empty);
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "", repeat: "" });

  useEffect(() => {
    if (data) setProfile({ displayName: data.displayName ?? "", bio: data.bio ?? "", avatarUrl: data.avatarUrl ?? "", email: data.email ?? "" });
  }, [data]);

  const failed = (e: Error) => toast({ title: e.message, variant: "destructive" });
  const saveProfile = useMutation({
    mutationFn: () => staffApi("PATCH", "/api/staff/me", profile),
    onSuccess: () => {
      toast({ title: "Profile saved" });
      queryClient.invalidateQueries({ queryKey: ["/api/staff/me"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/whoami"] });
    },
    onError: failed,
  });
  const changePassword = useMutation({
    mutationFn: () => {
      if (passwords.newPassword !== passwords.repeat) throw new Error("Those passwords don't match");
      return staffApi("POST", "/api/staff/me/password", passwords);
    },
    onSuccess: () => {
      setPasswords({ currentPassword: "", newPassword: "", repeat: "" });
      toast({ title: "Password changed", description: "Any other sessions have been signed out." });
    },
    onError: failed,
  });

  return (
    <main className="min-h-screen bg-[#FEFCF9]">
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
        <Link href="/admin"><span className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-navy cursor-pointer"><ArrowLeft className="w-4 h-4" /> Back</span></Link>
        <h1 className="text-2xl font-bold font-mono text-navy">My account</h1>

        <form onSubmit={e => { e.preventDefault(); saveProfile.mutate(); }} className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-semibold">Public profile</h2>
            <p className="text-sm text-gray-500">Readers see this with your articles.</p>
          </div>
          <div><Label htmlFor="a-name">Byline</Label><Input id="a-name" required value={profile.displayName} onChange={e => setProfile({ ...profile, displayName: e.target.value })} /></div>
          <div><Label htmlFor="a-bio">Short bio</Label><Textarea id="a-bio" rows={3} maxLength={600} value={profile.bio} onChange={e => setProfile({ ...profile, bio: e.target.value })} /></div>
          <div><Label htmlFor="a-avatar">Photo link</Label><Input id="a-avatar" placeholder="https://…" value={profile.avatarUrl} onChange={e => setProfile({ ...profile, avatarUrl: e.target.value })} /></div>
          <div className="border-t pt-4">
            <Label htmlFor="a-email">Email <span className="text-gray-400 font-normal">(private: only you and administrators see it)</span></Label>
            <Input id="a-email" type="email" value={profile.email} onChange={e => setProfile({ ...profile, email: e.target.value })} />
          </div>
          <p className="text-xs text-gray-400">Signed in as <span className="font-mono">{data?.username}</span> · {data?.role}</p>
          <Button type="submit" disabled={saveProfile.isPending} className="bg-navy">Save profile</Button>
        </form>

        <form onSubmit={e => { e.preventDefault(); changePassword.mutate(); }} className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
          <h2 className="font-semibold">Change password</h2>
          {([["currentPassword", "Current password", "current-password"], ["newPassword", "New password (10+ characters)", "new-password"], ["repeat", "Repeat new password", "new-password"]] as const).map(([key, label, auto]) => (
            <div key={key}>
              <Label htmlFor={`a-${key}`}>{label}</Label>
              <Input id={`a-${key}`} type="password" autoComplete={auto} value={passwords[key]} onChange={e => setPasswords({ ...passwords, [key]: e.target.value })} />
            </div>
          ))}
          <Button type="submit" variant="outline" disabled={changePassword.isPending || !passwords.currentPassword || !passwords.newPassword}>Change password</Button>
        </form>
      </div>
    </main>
  );
}
