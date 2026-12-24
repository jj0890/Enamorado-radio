import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { staffApi } from "@/lib/staffApi";

/** Where a one-time invitation or reset link lands. */
export default function StaffSetup() {
  // Read once, then remove it from the address bar and history
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "");
  const [account, setAccount] = useState<{ username: string; purpose: string } | null>(null);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
    staffApi("POST", "/api/staff/setup/check", { token }).then(setAccount).catch(e => setError(e.message));
  }, [token]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password !== repeat) return setError("Those passwords don't match");
    setBusy(true);
    setError("");
    try {
      await staffApi("POST", "/api/staff/setup", { token, password });
      setDone(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#FEFCF9] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-gray-200 rounded-xl p-8 space-y-5">
        <h1 className="text-2xl font-bold font-mono text-navy">
          {account?.purpose === "reset" ? "Reset your password" : "Set up your account"}
        </h1>
        {done ? (
          <>
            <p className="text-sm text-gray-600">Your password is saved. Sign in as <strong>{account?.username}</strong>.</p>
            <Button asChild className="w-full bg-navy"><Link href="/admin">Go to sign in</Link></Button>
          </>
        ) : account ? (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-gray-600">Choose a password for <strong>{account.username}</strong>. At least 10 characters.</p>
            <input type="text" autoComplete="username" value={account.username} readOnly hidden />
            <div>
              <Label htmlFor="password">New password</Label>
              <Input id="password" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="repeat">Repeat password</Label>
              <Input id="repeat" type="password" autoComplete="new-password" value={repeat} onChange={e => setRepeat(e.target.value)} />
            </div>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <Button type="submit" disabled={busy || !password} className="w-full bg-navy">
              {busy ? "Saving…" : "Save password"}
            </Button>
          </form>
        ) : (
          <p role={error ? "alert" : undefined} className={`text-sm ${error ? "text-red-600" : "text-gray-500"}`}>
            {error || "Checking your link…"}
          </p>
        )}
      </div>
    </main>
  );
}
