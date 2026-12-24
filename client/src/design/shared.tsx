import { Link, useLocation } from "wouter";
import type { ReactNode } from "react";
import { FixtureImage } from "./FixtureImage";
import { player, usePlayer } from "./player";
import { byId, articleBySlug, fmtDuration, fmtLongDate, type Article, type Recording } from "./fixtures";
import { href } from "./routing";
import { kindLabel, pad } from "./useArchive";
import type { ConceptId } from "./tokens";

/** Link that keeps the preview query string (?player=…&embed=1) while navigating. */
export function DLink({ to, className, children, ...rest }: { to: string; className?: string; children: ReactNode } & Record<string, unknown>) {
  const [path, hash] = to.split("#");
  const search = typeof window === "undefined" ? "" : window.location.search;
  return <Link href={`${path}${search}${hash ? `#${hash}` : ""}`} className={className} {...rest}>{children}</Link>;
}

export function useNavigateKeepSearch() {
  const [, navigate] = useLocation();
  return (to: string) => navigate(`${to}${window.location.search}`);
}

/** Expanded content of an archive entry. Styled per concept through the dz-d-* classes. */
export function EntryDetail({ r, concept }: { r: Recording; concept: ConceptId }) {
  const p = usePlayer();
  const isThis = p.mode === "archive" && p.recordingId === r.id;
  const playing = isThis && p.status === "playing";
  const article = r.relatedArticle ? articleBySlug(r.relatedArticle) : undefined;
  const permalink = href(concept, "radio", r.id);
  return (
    <div className="dz-d">
      <div className="dz-d-art"><FixtureImage id={r.fixtureImage} src={r.artwork} alt={`Artwork for ${r.title}`} /></div>
      <div className="dz-d-main">
        <div className="dz-d-actions">
          <button type="button" className="dz-btn" onClick={() => player.playRecording(r.id)} aria-pressed={playing}>
            {playing ? "Pause" : isThis && p.status === "paused" ? "Resume" : "Play"} <span className="dz-tn">{fmtDuration(r.durationSec)}</span>
          </button>
          <CopyLink path={permalink} />
        </div>
        {r.note && <p className="dz-d-note"><span className="dz-d-label">Selector’s note</span>{r.note}</p>}
        {r.description && <p className="dz-d-desc">{r.description}</p>}
        {r.tracklist.length > 0 && <div className="dz-d-label">Tracklist</div>}
        <ol className="dz-d-tracks">
          {r.tracklist.map(t => (
            <li key={t.at + t.title}><span className="dz-tn">{fmtDuration(t.at)}</span><span>{t.artist} — {t.title}</span></li>
          ))}
        </ol>
        <p className="dz-d-meta">
          <span><span className="dz-d-label">Presenter</span><DLink to={`${href(concept, "home")}#residents`}>{r.presenter}</DLink></span>
          {article && <span><span className="dz-d-label">Related editorial</span><DLink to={href(concept, "article", article.slug)}>{article.title}</DLink></span>}
          <span><span className="dz-d-label">Permanent link</span><code>{permalink}</code></span>
        </p>
      </div>
    </div>
  );
}

function CopyLink({ path }: { path: string }) {
  return (
    <button
      type="button" className="dz-btn dz-btn--quiet"
      onClick={e => {
        const url = `${window.location.origin}${path}`;
        navigator.clipboard?.writeText(url).catch(() => {});
        const el = e.currentTarget; const old = el.textContent; el.textContent = "Link copied";
        setTimeout(() => (el.textContent = old), 1400);
      }}
    >Copy link</button>
  );
}

/** Article body renderer. Concept CSS decides measure, scale and image treatment. */
export function ArticleBody({ a, FigureWrap }: { a: Article; FigureWrap?: (p: { children: ReactNode; wide?: boolean }) => JSX.Element }) {
  return (
    <div className="dz-a-body">
      {a.body.map((b, i) => {
        if (b.type === "p") return <p key={i} className={i === 0 ? "dz-a-lede" : undefined}>{b.text}</p>;
        if (b.type === "h") return <h2 key={i} className="dz-a-h">{b.text}</h2>;
        if (b.type === "quote") return <blockquote key={i} className="dz-a-quote">{b.text}</blockquote>;
        if (b.type === "qa-q") return <p key={i} className="dz-a-q">{b.text}</p>;
        if (b.type === "qa-a") return <p key={i} className="dz-a-a">{b.text}</p>;
        const fig = (
          <figure className={`dz-a-fig${b.wide ? " dz-a-fig--wide" : ""}`}>
            <div className="dz-a-fig-img"><FixtureImage id={b.image!} alt={b.caption ?? ""} /></div>
            <figcaption>{b.caption}</figcaption>
          </figure>
        );
        return FigureWrap ? <FigureWrap key={i} wide={b.wide}>{fig}</FigureWrap> : <div key={i}>{fig}</div>;
      })}
    </div>
  );
}

export const companion = (a: Article) => (a.companion ? byId(a.companion) : undefined);
export const labelFor = (r: Recording) => `${pad(r.number)} ${r.title}, ${kindLabel(r)}, ${fmtLongDate(r.date)}`;

// ── Player ───────────────────────────────────────────────────────────────────
import { logoUrl } from "./myContent";
import { live, upcoming, fmtWeekdayShort, fmtRange, fmtTime } from "./fixtures";
import type { PlayerState } from "./player";

/** Your logo if you have supplied one, otherwise the concept's typeset wordmark. */
export const Wordmark = ({ children }: { children: ReactNode }) =>
  logoUrl ? <img src={logoUrl} alt="Enamorado Radio" style={{ display: "block", height: "1.4em", maxWidth: "100%", objectFit: "contain" }} /> : <>{children}</>;

export interface PlayerLine { kind: "live" | "archive" | "idle" | "warn"; title: string; sub: string; status: string }

/** What the player says in every state. One source of truth for all three concepts. */
export function playerLine(p: PlayerState): PlayerLine {
  const next = upcoming[0];
  const nextText = next ? `Next: ${fmtWeekdayShort(next.start)} ${fmtTime(next.start)} CT, ${next.programme}` : "No broadcast scheduled yet. The archive still plays.";
  if (p.status === "offline")
    return { kind: "warn", title: "Off air", sub: nextText, status: "The station is off air right now." };
  if (p.status === "unavailable")
    return { kind: "warn", title: "Stream unavailable", sub: "We can’t reach the stream. The archive still plays.", status: "Stream unavailable. Try again." };
  if (p.mode === "archive" && p.recordingId) {
    const r = byId(p.recordingId)!;
    return { kind: "archive", title: r.title, sub: `${r.presenter} · archive`, status: p.status === "loading" ? "Loading recording" : p.status === "paused" ? "Paused" : "Playing recording" };
  }
  if (p.status === "loading")
    return { kind: "live", title: live.programme, sub: `with ${live.presenter}`, status: "Connecting to the live stream" };
  return {
    kind: p.status === "playing" ? "live" : "idle",
    title: live.programme,
    sub: `with ${live.presenter} · ${fmtRange(live.start, live.end)} CT`,
    status: p.status === "playing" ? "Live" : "Ready to play live",
  };
}

export function PlayerControls({ withVolume = true }: { withVolume?: boolean }) {
  const p = usePlayer();
  const line = playerLine(p);
  const busy = p.status === "loading";
  const label = busy ? "Connecting" : p.status === "playing" ? "Pause" : p.status === "paused" ? "Resume" : p.status === "unavailable" ? "Retry" : p.status === "offline" ? "Try again" : p.mode === "archive" ? "Resume" : "Listen live";
  const onPress = () => (p.status === "unavailable" || p.status === "offline" ? player.retry() : player.toggle());
  return (
    <div className="dz-p" data-state={p.status} data-mode={p.mode}>
      <div className="dz-p-row">
        <button type="button" className="dz-p-main" onClick={onPress} disabled={busy} aria-label={`${label}${p.mode === "archive" && p.recordingId ? `, ${line.title}` : ", live radio"}`}>
          {label}
        </button>
        {p.mode === "archive" && (
          <button type="button" className="dz-p-live" onClick={() => player.goLive()}>Back to live</button>
        )}
      </div>
      {p.mode === "archive" && p.duration > 0 && (
        <div className="dz-p-seek">
          <span className="dz-tn">{fmtDuration(p.position)}</span>
          <input type="range" min={0} max={p.duration} step={1} value={p.position} aria-label="Seek" onChange={e => player.seek(Number(e.target.value))} />
          <span className="dz-tn">{fmtDuration(p.duration)}</span>
        </div>
      )}
      {withVolume && (
        <div className="dz-p-vol">
          <button type="button" onClick={() => player.toggleMute()} aria-pressed={p.muted}>{p.muted ? "Unmute" : "Mute"}</button>
          <input type="range" min={0} max={1} step={0.05} value={p.muted ? 0 : p.volume} aria-label="Volume" onChange={e => player.setVolume(Number(e.target.value))} />
        </div>
      )}
      <p className="dz-p-status" role="status" aria-live="polite">{line.status}</p>
    </div>
  );
}
