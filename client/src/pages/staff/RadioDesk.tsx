import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import NotificationBell from "@/components/staff/NotificationBell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import StreamingGuide from "@/components/StreamingGuide";
import { staffApi, whoamiQuery } from "@/lib/staffApi";

interface Track { time?: string; artist: string; title: string }
interface Recording {
  id: number; title: string; description: string | null; status: string; format: string;
  showId: number | null; seriesTitle: string | null; residentName: string; submittedBy: number | null;
  broadcastDate: string | null; scheduledAirDate: string | null; guests: string[] | null; tracklist: Track[] | null;
  artworkCredit: string | null; coverArtUrl: string | null; rightsNotes: string | null; rightsConfirmed: boolean;
  feedback: string | null; hasAudio: boolean; audioFileName: string | null; archiveEpisodeId: number | null;
  published: boolean; transferError?: string | null;
}
interface Programme {
  id: number; title: string; description: string | null; genre: string | null; status: string;
  hosts: { id: number; name: string; active: boolean }[];
}
interface Slot {
  id: number; showId: number | null; title: string; scheduledAt: string; duration: number;
  format: string; status: string; submissionId: number | null;
}
interface Streaming { username: string; password: string; mountPoint: string; canGoLive: boolean }
interface Desk {
  me: { id: number; producer: boolean };
  station: { mode: string; refusal: string | null };
  programmes: Programme[]; slots: Slot[]; submissions: Recording[];
  people: { id: number; name: string; radioRole: string | null }[];
  streaming: Streaming | null;
}

const DESK = ["/api/studio"];
const card = "bg-white border border-gray-200 rounded-xl p-4";
const heading = "font-mono text-xs uppercase tracking-widest text-gray-500 mb-2";
const select = "border border-gray-200 rounded-md px-2 h-10 text-sm bg-white w-full";
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "No date yet";
/** A Date as the value of a datetime-local input, in this browser's time zone. */
const local = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function label(r: Recording) {
  if (r.published) return "In the archive";
  if (r.status === "scheduled" && r.scheduledAirDate && new Date(r.scheduledAirDate) < new Date()) return "Did it air?";
  return ({
    draft: "Draft", pending: "Waiting for approval", "changes-requested": "Changes needed", approved: "Approved",
    rejected: "Declined", scheduled: "On the station timetable", aired: "Aired",
  } as Record<string, string>)[r.status] ?? r.status;
}
const tracksToText = (tracks: Track[] | null) =>
  (tracks ?? []).map(t => [t.time, t.artist ? `${t.artist} - ${t.title}` : t.title].filter(Boolean).join(" ")).join("\n");
const textToTracks = (text: string): Track[] =>
  text.split("\n").map(l => l.trim()).filter(Boolean).map(line => {
    const [, time, rest] = line.match(/^(?:((?:\d{1,2}:)?\d{1,2}:\d{2})\s+)?(.*)$/)!;
    const parts = rest.split(/\s+[-–—]\s+/);
    return { time: time ?? "", artist: parts.length > 1 ? parts[0] : "", title: parts.length > 1 ? parts.slice(1).join(" - ") : rest };
  });

/** Length of an audio file in seconds, or 0 if the browser can't tell. */
const lengthOf = (file: File) => new Promise<number>(resolve => {
  const audio = new Audio();
  const url = URL.createObjectURL(file);
  const done = (seconds: number) => { URL.revokeObjectURL(url); resolve(seconds); };
  audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0);
  audio.onerror = () => done(0);
  audio.src = url;
});

/** A change on the desk: run it, say what happened, and reload. */
function useAction() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onError: (e: Error) => toast({ title: e.message, variant: "destructive" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: DESK }),
  });
  return {
    busy: mutation.isPending,
    run: (action: () => Promise<unknown>, done?: string) =>
      mutation.mutate(action, { onSuccess: () => { if (done) toast({ title: done }); } }),
  };
}

/** The signed-in resident's own connection details for going live. */
function LiveDetails({ streaming }: { streaming: Streaming }) {
  const [shown, setShown] = useState(false);
  return (
    <section data-testid="live-details">
      <h2 className={heading}>Going live</h2>
      <div className={`${card} space-y-3`}>
        <dl className="grid gap-2 sm:grid-cols-3 text-sm">
          <div><dt className="text-gray-500">Username</dt><dd className="font-mono break-all">{streaming.username}</dd></div>
          <div><dt className="text-gray-500">Streaming password</dt><dd className="font-mono break-all">{shown ? streaming.password : "••••••••"}</dd></div>
          <div><dt className="text-gray-500">Mount point</dt><dd className="font-mono break-all">{streaming.mountPoint}</dd></div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setShown(!shown)}>{shown ? "Hide password" : "Show password"}</Button>
          <StreamingGuide credentials={{ azuracastUsername: streaming.username, azuracastPassword: streaming.password, mountPoint: streaming.mountPoint }} />
        </div>
      </div>
    </section>
  );
}

export default function RadioDesk({ onLogout }: { onLogout: () => void }) {
  const { data: who } = useQuery(whoamiQuery);
  const { data: desk, error } = useQuery<Desk>({
    queryKey: DESK, queryFn: () => staffApi("GET", "/api/studio"), refetchOnMount: "always", refetchInterval: 30_000,
  });
  const [openId, setOpenId] = useState<number | null>(null);
  const { run, busy } = useAction();

  const open = desk?.submissions.find(s => s.id === openId);
  const editorial = who?.role === "admin" || who?.role === "editor" || who?.role === "contributor";
  const producer = !!desk?.me.producer;

  const start = (showId: number, slot?: Slot) => run(async () => {
    const made = await staffApi<Recording>("POST", "/api/studio/submissions", {
      showId, slotId: slot?.id ?? null, format: slot?.format ?? "prerecorded",
      title: slot ? `${slot.title}, ${new Date(slot.scheduledAt).toLocaleDateString("en-US", { month: "long", day: "numeric" })}` : "New episode",
    });
    await setOpenId(made.id);
  });

  const upcoming = (desk?.slots ?? []).filter(s => s.status === "scheduled" && new Date(s.scheduledAt).getTime() + s.duration * 60_000 > Date.now());
  const needs = (desk?.submissions ?? []).filter(s =>
    s.status === "pending" ||
    (s.status === "approved" && (s.format !== "live" || (!!s.broadcastDate && new Date(s.broadcastDate) < new Date()))) ||
    (s.status === "scheduled" && !!s.scheduledAirDate && new Date(s.scheduledAirDate) < new Date()) ||
    (s.status === "aired" && !s.published));
  const previous = (desk?.submissions ?? []).filter(s => s.status === "aired");

  const row = (r: Recording) => (
    <li key={r.id}>
      <button onClick={() => setOpenId(r.id)} data-testid={`recording-${r.id}`}
        className={`w-full text-left ${card} py-3 flex items-center gap-3 hover:border-navy ${openId === r.id ? "border-navy" : ""}`}>
        <span className="flex-1 min-w-0">
          <span className="block truncate font-medium">{r.title}</span>
          <span className="block truncate text-xs text-gray-500">{r.seriesTitle || "Resident page"} · {r.residentName}</span>
        </span>
        <Badge variant={["pending", "changes-requested"].includes(r.status) ? "default" : "outline"}>{label(r)}</Badge>
      </button>
    </li>
  );
  const list = (title: string, items: Recording[], empty: string) => (
    <section>
      <h2 className={heading}>{title} ({items.length})</h2>
      {items.length ? <ul className="space-y-2">{items.map(row)}</ul> : <p className="text-sm text-gray-500">{empty}</p>}
    </section>
  );

  return (
    <main className="min-h-screen bg-[#FEFCF9] pb-44">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 min-h-14 py-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono font-bold text-navy tracking-wider">ENAMORADO · RADIO</span>
          <div className="flex flex-wrap items-center gap-1">
            <NotificationBell />
            {editorial && <Button asChild variant="ghost" size="sm"><Link href="/admin">Newsroom</Link></Button>}
            <Button asChild variant="ghost" size="sm"><Link href="/admin/account">My account</Link></Button>
            <Button variant="ghost" size="sm" onClick={onLogout}>Sign out</Button>
          </div>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 py-8 space-y-8">
        <h1 className="text-2xl font-bold font-mono">{producer ? "Station desk" : `Hi ${who?.displayName ?? ""}`}</h1>
        {error && <p role="alert" className="text-sm text-red-600">{(error as Error).message}</p>}
        {producer && desk && (desk.station.refusal || desk.station.mode === "simulated") && (
          <p role="status" data-testid="station-mode" className="border border-amber-300 bg-amber-50 rounded-lg p-3 text-sm">
            {desk.station.refusal ?? "Simulated station: recordings you send go nowhere and nothing is broadcast."}
          </p>
        )}

        {open && desk && <RecordingPanel key={open.id} recording={open} producer={producer}
          slot={desk.slots.find(s => s.submissionId === open.id)} stationOff={!!desk.station.refusal} onClose={() => setOpenId(null)} />}

        {producer && list("Needs you", needs, "Nothing is waiting on you.")}

        <section>
          <h2 className={heading}>Upcoming broadcasts ({upcoming.length})</h2>
          {!upcoming.length && <p className="text-sm text-gray-500">No broadcasts are booked.</p>}
          <ul className="space-y-2">
            {upcoming.map(s => {
              const recording = desk?.submissions.find(r => r.id === s.submissionId);
              return (
                <li key={s.id} className={`${card} flex flex-wrap items-center gap-3`} data-testid={`slot-${s.id}`}>
                  <span className="font-mono text-sm w-44">{when(s.scheduledAt)}</span>
                  <span className="flex-1 min-w-40">
                    <span className="block font-medium">{s.title}</span>
                    <span className="block text-xs text-gray-500">{s.duration} min · {s.format === "live" ? "Live" : "Prerecorded"}</span>
                  </span>
                  {recording
                    ? <Button size="sm" variant="outline" onClick={() => setOpenId(recording.id)}>{label(recording)}</Button>
                    : <Button size="sm" className="bg-navy" disabled={busy} onClick={() => start(s.showId!, s)}>
                        {s.format === "live" ? "Add show details" : "Submit recording"}
                      </Button>}
                  {producer && <Button size="sm" variant="ghost" className="text-red-600"
                    onClick={() => window.confirm(`Cancel ${s.title} on ${when(s.scheduledAt)}?`) && run(() => staffApi("DELETE", `/api/studio/slots/${s.id}`), "Broadcast cancelled")}>Cancel</Button>}
                </li>
              );
            })}
          </ul>
        </section>

        {producer
          ? list("All recordings", desk?.submissions ?? [], "No recordings yet.")
          : <>
              {list("In progress", (desk?.submissions ?? []).filter(s => s.status !== "aired"), "Start from an upcoming broadcast, or from a programme below.")}
              {list("Previous broadcasts", previous, "Nothing has aired yet.")}
            </>}

        <Programmes desk={desk} producer={producer} onStart={start} />

        {desk?.streaming?.canGoLive && <LiveDetails streaming={desk.streaming} />}
      </div>
    </main>
  );
}

function Programmes({ desk, producer, onStart }: { desk?: Desk; producer: boolean; onStart: (showId: number) => void }) {
  const { run, busy } = useAction();
  const [form, setForm] = useState({ title: "", genre: "" });
  const [booking, setBooking] = useState({ showId: "", startsAt: "", durationMinutes: 60, format: "prerecorded" });

  return (
    <section className="space-y-3">
      <h2 className={heading}>{producer ? "Programmes" : "Your programmes"}</h2>
      {!desk?.programmes.length && <p className="text-sm text-gray-500">{producer ? "Add the first programme below." : "A producer hasn't given you a programme yet."}</p>}
      {desk?.programmes.map(p => (
        <div key={p.id} className={card} data-testid={`programme-${p.id}`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium flex-1">{p.title}</span>
            <Button size="sm" variant="outline" onClick={() => onStart(p.id)}>New recording</Button>
          </div>
          <p className="text-xs text-gray-500">
            {p.hosts.length ? `Hosted by ${p.hosts.map(h => h.name + (h.active ? "" : " (inactive)")).join(", ")}` : "No host yet"}
          </p>
          <Textarea aria-label={`Description of ${p.title}`} defaultValue={p.description ?? ""} rows={2} className="mt-2 text-sm"
            placeholder="What is this programme about?"
            onBlur={e => e.target.value !== (p.description ?? "") && run(() => staffApi("PATCH", `/api/studio/programmes/${p.id}`, { description: e.target.value }), "Saved")} />
          {producer && (
            <fieldset className="mt-2 flex flex-wrap gap-3 text-sm">
              <legend className="sr-only">Hosts of {p.title}</legend>
              <span className="text-gray-500">Hosts:</span>
              {desk.people.map(person => (
                <label key={person.id} className="flex items-center gap-1">
                  <input type="checkbox" disabled={busy} checked={p.hosts.some(h => h.id === person.id)}
                    onChange={e => {
                      // Read the box now: by the time the request runs, the screen has reset it
                      const others = p.hosts.filter(h => h.active && h.id !== person.id).map(h => h.id);
                      const adminIds = e.target.checked ? [...others, person.id] : others;
                      run(() => staffApi("PUT", `/api/studio/programmes/${p.id}/hosts`, { adminIds }), "Hosts updated");
                    }} />
                  {person.name}
                </label>
              ))}
            </fieldset>
          )}
        </div>
      ))}

      {producer && (
        <div className="grid md:grid-cols-2 gap-3">
          <form className={`${card} space-y-2`} onSubmit={e => {
            e.preventDefault();
            run(async () => { await staffApi("POST", "/api/studio/programmes", form); setForm({ title: "", genre: "" }); }, "Programme added");
          }}>
            <h3 className="font-medium text-sm">New programme</h3>
            <Input aria-label="Programme name" placeholder="Name" required value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
            <Input aria-label="Genre" placeholder="Genre (optional)" value={form.genre} onChange={e => setForm({ ...form, genre: e.target.value })} />
            <Button type="submit" className="bg-navy" disabled={busy}>Add programme</Button>
          </form>
          <form className={`${card} space-y-2`} onSubmit={e => {
            e.preventDefault();
            run(() => staffApi("POST", "/api/studio/slots", {
              ...booking, showId: Number(booking.showId), startsAt: new Date(booking.startsAt).toISOString(),
            }), "Broadcast booked");
          }}>
            <h3 className="font-medium text-sm">Book a broadcast</h3>
            <select aria-label="Programme to book" required className={select} value={booking.showId} onChange={e => setBooking({ ...booking, showId: e.target.value })}>
              <option value="">Choose a programme</option>
              {desk?.programmes.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
            <Input aria-label="Start time" type="datetime-local" required value={booking.startsAt} onChange={e => setBooking({ ...booking, startsAt: e.target.value })} />
            <div className="flex gap-2">
              <Input aria-label="Length in minutes" type="number" min={5} max={720} value={booking.durationMinutes} onChange={e => setBooking({ ...booking, durationMinutes: Number(e.target.value) })} />
              <select aria-label="Format" className={select} value={booking.format} onChange={e => setBooking({ ...booking, format: e.target.value })}>
                <option value="prerecorded">Prerecorded</option>
                <option value="live">Live</option>
              </select>
            </div>
            <Button type="submit" className="bg-navy" disabled={busy}>Book</Button>
          </form>
        </div>
      )}
    </section>
  );
}

function Field({ label: text, children }: { label: string; children: ReactNode }) {
  return <div className="space-y-1"><Label>{text}</Label>{children}</div>;
}

function RecordingPanel({ recording: r, producer, slot, stationOff, onClose }: { recording: Recording; producer: boolean; slot?: Slot; stationOff: boolean; onClose: () => void }) {
  const { run, busy } = useAction();
  const [form, setForm] = useState({
    title: r.title, description: r.description ?? "", broadcastDate: local(r.broadcastDate),
    guests: (r.guests ?? []).join(", "), tracklist: tracksToText(r.tracklist), artworkCredit: r.artworkCredit ?? "",
    rightsNotes: r.rightsNotes ?? "", rightsConfirmed: r.rightsConfirmed,
  });
  const [feedback, setFeedback] = useState("");
  const [airDate, setAirDate] = useState(local(slot?.scheduledAt ?? r.broadcastDate));
  const at = (suffix = "") => `/api/studio/submissions/${r.id}${suffix}`;
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  const canEdit = producer || ["draft", "changes-requested"].includes(r.status);
  const canReplaceAudio = r.status !== "scheduled" && (canEdit || (r.format === "live" && !r.published && ["approved", "aired"].includes(r.status)));
  const passed = (iso: string | null | undefined) => !!iso && new Date(iso) < new Date();

  const save = () => staffApi("PATCH", at(), {
    ...form,
    broadcastDate: form.broadcastDate ? new Date(form.broadcastDate).toISOString() : null,
    guests: form.guests.split(",").map(g => g.trim()).filter(Boolean),
    tracklist: textToTracks(form.tracklist),
  });
  const upload = (kind: "audio" | "artwork", file: File) => run(async () => {
    const body = new FormData();
    body.append("file", file);
    const res = await fetch(at(`/${kind}`), { method: "POST", credentials: "include", body });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "The upload failed");
    if (kind === "audio") {
      const seconds = await lengthOf(file);
      if (seconds && canEdit) await staffApi("PATCH", at(), { duration: seconds });
    }
  }, kind === "audio" ? "Recording uploaded" : "Artwork uploaded");
  const act = (suffix: string, body: unknown, done: string) => run(() => staffApi("POST", at(suffix), body), done);

  return (
    <section className={`${card} border-navy space-y-4`} data-testid="recording-panel" aria-label="Recording">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h2 className="text-lg font-bold">{r.title}</h2>
          <p className="text-sm text-gray-500">{r.seriesTitle || "Resident page"} · {r.residentName} · {r.format === "live" ? "Live" : "Prerecorded"}</p>
        </div>
        <Badge>{label(r)}</Badge>
        <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
      </div>

      {r.feedback && r.status !== "approved" && (
        <p role="status" className="border border-amber-300 bg-amber-50 rounded-lg p-3 text-sm"><strong>From the producers:</strong> {r.feedback}</p>
      )}
      {producer && r.transferError && r.status === "approved" && (
        <p role="alert" className="border border-red-200 bg-red-50 rounded-lg p-3 text-sm">
          The station didn't accept it: {r.transferError.replace(/\.$/, "")}. Press "Send to station" to try again; nothing is uploaded twice.
        </p>
      )}

      <fieldset disabled={!canEdit} className="grid md:grid-cols-2 gap-3">
        <Field label="Episode title"><Input aria-label="Episode title" value={form.title} onChange={set("title")} /></Field>
        <Field label="Broadcast date"><Input aria-label="Broadcast date" type="datetime-local" value={form.broadcastDate} onChange={set("broadcastDate")} /></Field>
        <div className="md:col-span-2"><Field label="Description"><Textarea aria-label="Description" rows={3} value={form.description} onChange={set("description")} /></Field></div>
        <Field label="Guests (separate with commas)"><Input aria-label="Guests" value={form.guests} onChange={set("guests")} /></Field>
        <Field label="Artwork credit"><Input aria-label="Artwork credit" value={form.artworkCredit} onChange={set("artworkCredit")} /></Field>
        <div className="md:col-span-2">
          <Field label="Tracklist, one per line: 12:30 Artist - Title (times are optional)">
            <Textarea aria-label="Tracklist" rows={5} className="font-mono text-xs" value={form.tracklist} onChange={set("tracklist")} />
          </Field>
        </div>
        <div className="md:col-span-2"><Field label="Permissions: anything a producer should know about music, interviews or artwork">
          <Textarea aria-label="Permissions notes" rows={2} value={form.rightsNotes} onChange={set("rightsNotes")} />
        </Field></div>
        <label className="md:col-span-2 flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={form.rightsConfirmed} onChange={e => setForm({ ...form, rightsConfirmed: e.target.checked })} />
          I have permission to broadcast and archive this recording and its artwork.
        </label>
      </fieldset>

      <div className="grid md:grid-cols-2 gap-3 text-sm">
        <div className="space-y-2">
          <p className="font-medium">Recording</p>
          {r.hasAudio
            ? <><p className="text-gray-500 truncate">{r.audioFileName}</p><audio controls preload="none" className="w-full" src={`${at("/audio")}?v=${encodeURIComponent(r.audioFileName ?? "")}`} /></>
            : <p className="text-gray-500">{r.format === "live" ? "Add the recording after the show." : "No file yet."}</p>}
          {canReplaceAudio && <input type="file" aria-label="Recording file" accept=".mp3,.m4a,.aac,.flac,.wav,.ogg" disabled={busy}
            onChange={e => e.target.files?.[0] && upload("audio", e.target.files[0])} />}
        </div>
        <div className="space-y-2">
          <p className="font-medium">Artwork</p>
          {r.coverArtUrl ? <img src={r.coverArtUrl} alt="Episode artwork" className="w-24 h-24 object-cover rounded" /> : <p className="text-gray-500">None yet.</p>}
          {canEdit && <input type="file" aria-label="Artwork file" accept=".jpg,.jpeg,.png,.webp" disabled={busy}
            onChange={e => e.target.files?.[0] && upload("artwork", e.target.files[0])} />}
        </div>
      </div>
      {busy && <p className="text-sm text-gray-500" role="status">Working… large files can take a few minutes.</p>}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => run(save, "Saved")}>Save</Button>
          {["draft", "changes-requested"].includes(r.status) && (
            <Button className="bg-navy" disabled={busy} onClick={() => run(async () => { await save(); await staffApi("POST", at("/submit")); }, "Sent for approval")}>
              Send for approval
            </Button>
          )}
        </div>
      )}

      {producer && r.status === "pending" && (
        <div className="border-t pt-3 space-y-2">
          <Textarea aria-label="Feedback for the host" rows={2} placeholder="What should change? Needed unless you approve." value={feedback} onChange={e => setFeedback(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button className="bg-navy" disabled={busy} onClick={() => act("/review", { decision: "approve" }, "Approved")}>Approve</Button>
            {r.submittedBy && <Button variant="outline" disabled={busy} onClick={() => act("/review", { decision: "changes", feedback }, "Changes requested")}>Ask for changes</Button>}
            <Button variant="ghost" className="text-red-600" disabled={busy} onClick={() => act("/review", { decision: "reject", feedback }, "Declined")}>Decline</Button>
          </div>
        </div>
      )}

      {producer && r.status === "approved" && r.format !== "live" && (
        <div className="border-t pt-3 flex flex-wrap items-end gap-2">
          <Field label="Air time"><Input aria-label="Air time" type="datetime-local" value={airDate} onChange={e => setAirDate(e.target.value)} /></Field>
          <Button className="bg-navy" disabled={busy || !airDate || stationOff}
            onClick={() => act("/schedule", { airDate: new Date(airDate).toISOString() }, "Sent to the station")}>Send to station</Button>
        </div>
      )}

      {producer && (r.status === "scheduled" || (r.status === "approved" && r.format === "live")) && (
        <div className="border-t pt-3 space-y-2">
          <p className="text-sm text-gray-600">
            {r.status === "scheduled" ? `Set for ${when(r.scheduledAirDate)}.` : `Live on ${when(slot?.scheduledAt ?? r.broadcastDate)}.`}{" "}
            Nothing counts as aired until you confirm it.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button className="bg-navy" disabled={busy || !passed(r.scheduledAirDate ?? slot?.scheduledAt ?? r.broadcastDate)}
              onClick={() => act("/confirm-aired", undefined, "Confirmed as aired")}>Confirm it aired</Button>
            {r.status === "scheduled" && <Button variant="outline" disabled={busy} onClick={() => act("/did-not-air", undefined, "Back to approved")}>It didn't air / change the time</Button>}
          </div>
        </div>
      )}

      {producer && r.status === "aired" && (
        <div className="border-t pt-3 flex flex-wrap items-center gap-2">
          {r.published ? (
            <>
              <Button asChild variant="outline"><Link href={`/episode/${r.archiveEpisodeId}`}>View in the archive</Link></Button>
              <Button variant="ghost" className="text-red-600" disabled={busy} onClick={() => act("/unpublish", undefined, "Taken out of the archive")}>Take down</Button>
              <Button variant="outline" disabled={busy} onClick={() => run(async () => { await save(); await staffApi("POST", at("/publish")); }, "Archive page updated")}>Update the archive page</Button>
            </>
          ) : (
            <Button className="bg-navy" disabled={busy || !r.hasAudio} onClick={() => run(async () => { await save(); await staffApi("POST", at("/publish")); }, "Published to the archive")}>
              Publish to the archive
            </Button>
          )}
          {!r.hasAudio && <span className="text-sm text-gray-500">Upload the recording first.</span>}
        </div>
      )}
    </section>
  );
}
