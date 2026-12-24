import { useState } from "react";
import "@fontsource-variable/public-sans/wght.css";
import "./archive.css";
import { articles, articleBySlug, issue, live, upcoming, residents, recordings, album, fmtDayMonth, fmtDuration, fmtLongDate, fmtRange, fmtWeekday, fmtWeekdayShort, fmtTime, NOW, byId, type Recording } from "../fixtures";
import { FILTERS, pad, useArchive, kindLabel } from "../useArchive";
import { ArticleBody, DLink, EntryDetail, PlayerControls, playerLine, useNavigateKeepSearch, Wordmark } from "../shared";
import { FixtureImage } from "../FixtureImage";
import { href, type Route } from "../routing";
import { cssVars, tokens } from "../tokens";
import { player, usePlayer } from "../player";

const C = "archive" as const;

function Masthead({ view }: { view: Route["view"] }) {
  const p = usePlayer();
  const line = playerLine(p);
  const nav: [string, string, boolean][] = [
    ["Radio", href(C, "radio"), view === "radio"],
    ["Editorial", href(C, "editorial"), view === "editorial" || view === "article"],
    ["Archive", `${href(C, "radio")}#archive`, false],
    ["Residents", `${href(C)}#residents`, false],
    ["Community", `${href(C)}#community`, false],
  ];
  return (
    <header className="b-top">
      <div className="b-strip">
        <span>San Antonio, TX</span>
        <span className="dz-tn">{fmtWeekdayShort(NOW)} {fmtDayMonth(NOW)}.{NOW.slice(0, 4)}</span>
        <span className="b-onair"><i className={`b-dot${line.kind === "warn" ? " is-off" : ""}`} aria-hidden /> {line.kind === "warn" ? line.title : `On air: ${live.programme}`}</span>
        <span>Issue {issue.number}</span>
      </div>
      <h1 className="b-mast"><DLink to={href(C)}><Wordmark>Enamorado Radio</Wordmark></DLink></h1>
      <nav aria-label="Primary" className="b-nav">
        <ul>{nav.map(([l, to, cur]) => <li key={l}><DLink to={to} aria-current={cur ? "page" : undefined}>{l}</DLink></li>)}</ul>
      </nav>
    </header>
  );
}

function Label({ children, id }: { children: React.ReactNode; id?: string }) {
  return <h2 className="b-label" id={id}>{children}</h2>;
}

function Rows({ items, openId, onToggle, years = false }: { items: Recording[]; openId: string | null; onToggle: (id: string) => void; years?: boolean }) {
  let lastYear = "";
  return (
    <ol className="b-rows">
      {items.map(r => {
        const yr = r.date.slice(0, 4);
        const showYear = years && yr !== lastYear;
        lastYear = yr;
        const open = openId === r.id;
        return (
          <li key={r.id} className="b-row" data-open={open || undefined}>
            {showYear && <div className="b-year dz-tn" aria-hidden>{yr}</div>}
            <button type="button" className="b-row-btn" aria-expanded={open} aria-controls={`b-e-${r.id}`} id={`b-h-${r.id}`} onClick={() => onToggle(r.id)}>
              <span className="b-num dz-tn">{pad(r.number)}</span>
              <span className="b-title">{r.title}</span>
              <span className="b-pres">{r.presenter}</span>
              <span className="b-date dz-tn">{fmtDayMonth(r.date)}</span>
              <span className="b-dur dz-tn">{fmtDuration(r.durationSec)}</span>
              <span className="b-plus" aria-hidden>{open ? "−" : "+"}</span>
            </button>
            <div id={`b-e-${r.id}`} role="region" aria-labelledby={`b-h-${r.id}`} hidden={!open} className="b-detail">
              {open && <EntryDetail r={r} concept={C} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function ListeningColumn() {
  const p = usePlayer();
  const line = playerLine(p);
  return (
    <aside className="b-listen" aria-label="Listening">
      <Label>Listening</Label>
      <p className="b-live"><i className={`b-dot${line.kind === "warn" ? " is-off" : ""}`} aria-hidden /> {p.mode === "archive" ? "Archive" : line.kind === "warn" ? line.title : "Live"} <span className="dz-tn">{p.mode === "live" && line.kind !== "warn" ? `${fmtRange(live.start, live.end)} CT` : ""}</span></p>
      <p className="b-prog">{line.title}</p>
      <p className="b-sub">{line.sub}</p>
      {p.mode === "live" && line.kind !== "warn" && <p className="b-np">Now playing: {live.nowPlaying.artist}, {live.nowPlaying.title}</p>}
      <PlayerControls />
      <Label>Up next</Label>
      <ol className="b-sched">
        {!upcoming.length && <li><span>Nothing scheduled yet.</span></li>}
        {upcoming.map(b => (
          <li key={b.id}><span className="dz-tn">{fmtWeekdayShort(b.start)} {fmtTime(b.start)}</span><span>{b.programme}<small>{b.presenter}</small></span></li>
        ))}
      </ol>
    </aside>
  );
}

function MiniBar() {
  const p = usePlayer();
  const line = playerLine(p);
  return (
    <div className="b-mini" role="region" aria-label="Player">
      <div className="b-mini-text">
        <span className="b-mini-k"><i className={`b-dot${line.kind === "warn" ? " is-off" : ""}`} aria-hidden /> {p.mode === "archive" ? "Archive" : line.kind === "warn" ? "Off air" : "On air"}</span>
        <span className="b-mini-t">{line.title}</span>
      </div>
      <PlayerControls withVolume={false} />
    </div>
  );
}

function Home() {
  const [open, setOpen] = useState<string | null>(null);
  const latest = [...recordings].sort((a, b) => b.number - a.number).slice(0, 3);
  const mixes = recordings.filter(r => r.kind === "community");
  const [feat, ...rest] = articles;
  const week = (
    <ol className="b-sched">
      {!upcoming.length && <li><span>Nothing scheduled yet.</span></li>}
      {upcoming.map(b => (
        <li key={b.id}><span className="dz-tn">{fmtWeekdayShort(b.start)} {fmtTime(b.start)}</span><span>{b.programme}<small>{b.presenter}</small></span></li>
      ))}
    </ol>
  );
  return (
    <div className="b-grid">
      <div className="b-col">
        <section className="b-s b-s-onair" aria-labelledby="b-onair">
          <Label id="b-onair">On air</Label>
          <p className="b-big">{live.programme}</p>
          <p className="b-sub">with {live.presenter}</p>
          <p className="b-sub dz-tn">{fmtWeekday(live.start)} {fmtRange(live.start, live.end)} CT</p>
          <div className="b-m-only"><PlayerControls /></div>
        </section>
        <section className="b-s b-s-week" aria-labelledby="b-week">
          <Label id="b-week">This week</Label>
          {week}
        </section>
        <section className="b-s b-s-residents" aria-labelledby="residents">
          <Label id="residents">Residents</Label>
          <ul className="b-people">
            {residents.map(r => <li key={r.id}><strong>{r.name}</strong><span>{r.role}</span><span>{r.bio}</span></li>)}
          </ul>
        </section>
      </div>

      <div className="b-col">
        <section className="b-s b-s-feat" aria-labelledby="b-feat">
          <Label id="b-feat">Featured editorial</Label>
          <p className="b-kind">{feat.kind} · <span className="dz-tn">{fmtLongDate(feat.date)}</span></p>
          <h3 className="b-h"><DLink to={href(C, "article", feat.slug)}>{feat.title}</DLink></h3>
          <p className="b-deck">{feat.deck}</p>
          <p className="b-credits">{feat.authors.map(a => `${a.role} ${a.name}`).join(" · ")}</p>
          <p><DLink to={href(C, "article", feat.slug)} className="b-more">Read, <span className="dz-tn">{feat.readingMinutes}</span> min</DLink></p>
        </section>
        <section className="b-s b-s-index" aria-labelledby="b-issue">
          <Label id="b-issue">Also in issue {issue.number}</Label>
          <ul className="b-index">
            {!rest.length && <li>The next piece is on its way.</li>}
            {rest.map(a => (
              <li key={a.slug}><DLink to={href(C, "article", a.slug)}><span>{a.title}</span><small>{a.kind} · <span className="dz-tn">{a.readingMinutes}</span> min</small></DLink></li>
            ))}
          </ul>
        </section>
        <section className="b-s b-s-album" aria-labelledby="b-album">
          <Label id="b-album">Album recommendation</Label>
          <p className="b-big b-big--s">{album.title}</p>
          <p className="b-sub">{album.artist}, {album.year}. {album.label}</p>
          <p className="b-note">{album.note}</p>
        </section>
      </div>

      <div className="b-col">
        <section className="b-s b-s-sel" aria-labelledby="b-sel">
          <Label id="b-sel">Selected listening</Label>
          <Rows items={latest} openId={open} onToggle={id => setOpen(open === id ? null : id)} />
          <p><DLink to={href(C, "radio")} className="b-more">All {recordings.length} recordings</DLink></p>
        </section>
      </div>

      <div className="b-col b-c4">
        <ListeningColumn />
        <section className="b-s b-s-community" aria-labelledby="community">
          <Label id="community">Community</Label>
          <ul className="b-mixes">
            {!mixes.length && <li>Community mixes will appear here. Send us one.</li>}
            {mixes.map(r => (
              <li key={r.id}>
                <button type="button" onClick={() => player.playRecording(r.id)}>
                  <span className="b-mx-t">{r.title}</span>
                  <span className="b-mx-s">{r.presenter} · <span className="dz-tn">{fmtDuration(r.durationSec)}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Radio({ openId }: { openId?: string }) {
  const arch = useArchive();
  const nav = useNavigateKeepSearch();
  const toggle = (id: string) => nav(openId === id ? href(C, "radio") : href(C, "radio", id));
  return (
    <div className="b-grid b-grid--radio">
      <div className="b-wide">
        <div className="b-arch-head" id="archive">
          <h2 className="b-h2">Archive <span className="dz-tn b-count">{arch.items.length}/{arch.total}</span></h2>
          <label className="b-search"><span>Search</span><input type="search" value={arch.query} onChange={e => arch.setQuery(e.target.value)} placeholder="Title, presenter, track" /></label>
        </div>
        <div className="b-filters" role="group" aria-label="Filter archive">
          {FILTERS.map(f => <button key={f.id} type="button" aria-pressed={arch.filter === f.id} onClick={() => arch.setFilter(f.id)}>{f.label}</button>)}
          <button type="button" className="b-sort" onClick={() => arch.setNewestFirst(!arch.newestFirst)}>Year {arch.newestFirst ? "↓" : "↑"}</button>
        </div>
        {arch.items.length ? <Rows items={arch.items} openId={openId ?? null} onToggle={toggle} years /> : <p className="b-empty">Nothing matches “{arch.query}”.</p>}
      </div>
      <div className="b-c4"><ListeningColumn /></div>
    </div>
  );
}

function Editorial() {
  return (
    <div className="b-grid b-grid--radio">
      <div className="b-wide">
        <h2 className="b-h2">Editorial</h2>
        <Label>Issue {issue.number} contents</Label>
        <ol className="b-toc">
          {issue.contents.map((c, i) => {
            const a = articleBySlug(c.slug)!;
            return <li key={c.slug}><DLink to={href(C, "article", a.slug)}><span className="dz-tn">{String(i + 1).padStart(2, "0")}</span><span className="b-toc-t">{a.title}</span><span>{a.kind}</span><span className="dz-tn">{fmtDayMonth(a.date)}</span><span className="dz-tn">{a.readingMinutes} min</span></DLink></li>;
          })}
        </ol>
        <p className="b-note b-note--pad">Three features at launch. The same list scales by issue and year.</p>
      </div>
      <div className="b-c4"><ListeningColumn /></div>
    </div>
  );
}

function Article({ slug }: { slug?: string }) {
  const a = articleBySlug(slug ?? "") ?? articles[0];
  const comp = a.companion ? byId(a.companion) : undefined;
  return (
    <article className="b-article">
      <aside className="b-a-meta">
        <p className="b-kind">{a.kind}</p>
        <p className="dz-tn">{fmtLongDate(a.date)}</p>
        <p className="dz-tn">{a.readingMinutes} min read</p>
        <ul className="b-credits-l">{a.authors.map(x => <li key={x.role + x.name}><small>{x.role}</small>{x.name}</li>)}</ul>
        {comp && (
          <div className="b-companion">
            <Label>Companion listening</Label>
            <p>{comp.title}</p>
            <button type="button" className="dz-btn" onClick={() => player.playRecording(comp.id)}>Play <span className="dz-tn">{fmtDuration(comp.durationSec)}</span></button>
          </div>
        )}
      </aside>
      <div className="b-a-main">
        <h2 className="b-a-title">{a.title}</h2>
        <p className="b-a-deck">{a.deck}</p>
        <figure className="b-a-hero">
          <div className="b-a-hero-img"><FixtureImage id={a.heroImage} alt={a.heroCaption} /></div>
          <figcaption>{a.heroCaption}</figcaption>
        </figure>
        <ArticleBody a={a} />
        <Label>Related</Label>
        <ul className="b-index">
          {a.related.map(id => {
            const r = byId(id), art = articleBySlug(id);
            if (r) return <li key={id}><DLink to={href(C, "radio", r.id)}><span>{pad(r.number)} {r.title}</span><small>{kindLabel(r)} recording</small></DLink></li>;
            if (art) return <li key={id}><DLink to={href(C, "article", art.slug)}><span>{art.title}</span><small>{art.kind}</small></DLink></li>;
            return null;
          })}
        </ul>
      </div>
    </article>
  );
}

export default function ArchiveConcept({ route }: { route: Route }) {
  return (
    <div className="dz-b" style={cssVars(tokens.archive)}>
      <a className="dz-skip" href="#main">Skip to content</a>
      <Masthead view={route.view} />
      <main id="main" tabIndex={-1}>
        {route.view === "home" && <Home />}
        {route.view === "radio" && <Radio openId={route.id} />}
        {route.view === "editorial" && <Editorial />}
        {route.view === "article" && <Article slug={route.id} />}
      </main>
      <footer className="b-foot"><span>Enamorado Radio, San Antonio, TX</span><span>Concept B: development fixtures</span></footer>
      <MiniBar />
    </div>
  );
}
