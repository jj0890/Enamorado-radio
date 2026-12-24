import { useState } from "react";
import "@fontsource-variable/instrument-sans/wdth.css";
import "@fontsource-variable/source-serif-4/opsz.css";
import "@fontsource-variable/source-serif-4/opsz-italic.css";
import "./journal.css";
import { articles, articleBySlug, issue, live, upcoming, residents, recordings, album, byId, fmtDayMonth, fmtDuration, fmtLongDate, fmtRange, fmtTime, fmtWeekdayShort, NOW, fmtWeekday, type Recording } from "../fixtures";
import { FILTERS, kindLabel, pad, useArchive } from "../useArchive";
import { ArticleBody, DLink, EntryDetail, PlayerControls, playerLine, useNavigateKeepSearch, Wordmark } from "../shared";
import { FixtureImage } from "../FixtureImage";
import { href, type Route } from "../routing";
import { cssVars, tokens } from "../tokens";
import { player, usePlayer } from "../player";

const C = "journal" as const;

function Masthead({ view }: { view: Route["view"] }) {
  const nav: [string, string, boolean][] = [
    ["Radio", href(C, "radio"), view === "radio"],
    ["Editorial", href(C, "editorial"), view === "editorial" || view === "article"],
    ["Archive", `${href(C, "radio")}#archive`, false],
    ["Residents", `${href(C)}#residents`, false],
    ["Community", `${href(C)}#community`, false],
  ];
  return (
    <header className="j-head">
      <div className="j-head-row">
        <h1 className="j-mast"><DLink to={href(C)}><Wordmark>Enamorado Radio</Wordmark></DLink></h1>
        <p className="j-head-meta"><span>San Antonio, TX</span><span className="dz-tn">{fmtWeekday(NOW)} {fmtDayMonth(NOW)}.{NOW.slice(0, 4)}</span><span>Issue {issue.number}</span></p>
      </div>
      <nav aria-label="Primary" className="j-nav">
        <ul>{nav.map(([l, to, cur]) => <li key={l}><DLink to={to} aria-current={cur ? "page" : undefined}>{l}</DLink></li>)}</ul>
      </nav>
    </header>
  );
}

/** Compact live controls: sticky under the masthead on larger screens, fixed to the bottom on phones. */
function AirBar() {
  const p = usePlayer();
  const line = playerLine(p);
  return (
    <div className="j-air" role="region" aria-label="Player">
      <div className="j-air-id">
        <span className="j-air-k"><i className={`j-dot${line.kind === "warn" ? " is-off" : ""}`} aria-hidden />{p.mode === "archive" ? "Archive" : line.kind === "warn" ? "Off air" : "On air"}</span>
        <span className="j-air-t">{line.title}</span>
        <span className="j-air-s">{line.sub}</span>
      </div>
      <PlayerControls />
    </div>
  );
}

function Rows({ items, openId, onToggle, years = false }: { items: Recording[]; openId: string | null; onToggle: (id: string) => void; years?: boolean }) {
  let last = "";
  return (
    <ol className="j-rows">
      {items.map(r => {
        const yr = r.date.slice(0, 4), showYear = years && yr !== last; last = yr;
        const open = openId === r.id;
        return (
          <li key={r.id} className="j-row" data-open={open || undefined}>
            {showYear && <div className="j-year dz-tn" aria-hidden>{yr}</div>}
            <button type="button" className="j-row-btn" aria-expanded={open} aria-controls={`j-e-${r.id}`} id={`j-h-${r.id}`} onClick={() => onToggle(r.id)}>
              <span className="j-num dz-tn">{pad(r.number)}</span>
              <span className="j-title">{r.title}</span>
              <span className="j-pres">{r.presenter}</span>
              <span className="j-date dz-tn">{fmtDayMonth(r.date)}</span>
              <span className="j-dur dz-tn">{fmtDuration(r.durationSec)}</span>
              <span className="j-plus" aria-hidden>{open ? "−" : "+"}</span>
            </button>
            <div id={`j-e-${r.id}`} role="region" aria-labelledby={`j-h-${r.id}`} hidden={!open} className="j-detail">
              {open && <EntryDetail r={r} concept={C} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const Sched = () => (
  <ol className="j-sched">
    {!upcoming.length && <li><span className="j-muted">Nothing scheduled yet.</span></li>}
    {upcoming.map(b => (
      <li key={b.id}><span className="j-sched-d">{fmtWeekdayShort(b.start)}</span><span className="j-sched-t dz-tn">{fmtTime(b.start)}</span><span className="j-sched-p">{b.programme}<small>{b.presenter}</small></span></li>
    ))}
  </ol>
);

function Home() {
  const [open, setOpen] = useState<string | null>(null);
  const [feat, ...rest] = articles;
  const latest = [...recordings].sort((a, b) => b.number - a.number).slice(0, 3);
  const mixes = recordings.filter(r => r.kind === "community");
  return (
    <>
      <div className="j-top">
        <article className="j-feat" aria-labelledby="j-fh">
          <p className="j-label">Featured editorial</p>
          <figure className="j-feat-fig">
            <div className="j-feat-img"><FixtureImage id={feat.heroImage} alt={feat.heroCaption} /></div>
            <figcaption>{feat.heroCaption}</figcaption>
          </figure>
          <p className="j-kicker">{feat.kind} <span className="dz-tn">· {fmtLongDate(feat.date)} · {feat.readingMinutes} min</span></p>
          <h2 className="j-headline" id="j-fh"><DLink to={href(C, "article", feat.slug)}>{feat.title}</DLink></h2>
          <p className="j-deck">{feat.deck}</p>
          <p className="j-credits">{feat.authors.map(a => `${a.role} ${a.name}`).join("  ·  ")}</p>
        </article>
        <aside className="j-rail" aria-label="Programme">
          <section className="j-sec" aria-labelledby="j-week">
            <h2 className="j-label" id="j-week">This week</h2>
            <Sched />
          </section>
          <section className="j-sec" aria-labelledby="j-sel">
            <h2 className="j-label" id="j-sel">Selected listening</h2>
            <Rows items={latest} openId={open} onToggle={id => setOpen(open === id ? null : id)} />
            <p><DLink to={href(C, "radio")} className="j-more">All {recordings.length} recordings</DLink></p>
          </section>
          <section className="j-sec" aria-labelledby="j-alb">
            <h2 className="j-label" id="j-alb">Album recommendation</h2>
            <p className="j-album-t">{album.title}</p>
            <p className="j-muted">{album.artist}, {album.year}. {album.label}</p>
            <p className="j-note">{album.note}</p>
          </section>
        </aside>
      </div>

      <div className="j-three">
        <section aria-labelledby="j-le">
          <h2 className="j-label" id="j-le">Latest editorial</h2>
          <ul className="j-list">
            {!rest.length && <li><span className="j-muted">The next piece is on its way.</span></li>}
            {rest.map(a => (
              <li key={a.slug}><DLink to={href(C, "article", a.slug)}><span className="j-li-k">{a.kind} · <span className="dz-tn">{a.readingMinutes} min</span></span><span className="j-li-t">{a.title}</span><span className="j-li-d">{a.deck}</span></DLink></li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="community">
          <h2 className="j-label" id="community">Community</h2>
          <ul className="j-list j-list--tight">
            {!mixes.length && <li><span className="j-muted">Community mixes will appear here. Send us one.</span></li>}
            {mixes.map(r => (
              <li key={r.id}><button type="button" onClick={() => player.playRecording(r.id)}><span className="j-li-t">{r.title}</span><span className="j-li-d">{r.presenter} · <span className="dz-tn">{fmtDuration(r.durationSec)}</span></span></button></li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="residents">
          <h2 className="j-label" id="residents">Residents</h2>
          <ul className="j-list j-list--tight">
            {residents.map(r => <li key={r.id}><span className="j-person"><span className="j-li-t">{r.name}</span><span className="j-li-k">{r.role}</span><span className="j-li-d">{r.bio}</span></span></li>)}
          </ul>
        </section>
      </div>
    </>
  );
}

function Radio({ openId }: { openId?: string }) {
  const arch = useArchive();
  const nav = useNavigateKeepSearch();
  const toggle = (id: string) => nav(openId === id ? href(C, "radio") : href(C, "radio", id));
  const p = usePlayer();
  const line = playerLine(p);
  return (
    <>
      <div className="j-top j-top--radio">
        <section className="j-now" aria-label="On air">
          <p className="j-label">{line.kind === "warn" ? line.title : "On air now"}</p>
          <h2 className="j-headline">{line.title}</h2>
          <p className="j-deck">{line.sub}</p>
          {p.mode === "live" && line.kind !== "warn" && <p className="j-np"><span className="j-li-k">Now playing</span>{live.nowPlaying.artist}, {live.nowPlaying.title}</p>}
        </section>
        <aside className="j-rail" aria-label="Upcoming">
          <section className="j-sec"><h2 className="j-label">Up next</h2><Sched /></section>
        </aside>
      </div>
      <section className="j-arch" id="archive" aria-labelledby="j-ah">
        <div className="j-arch-head">
          <h2 className="j-h2" id="j-ah">Archive <span className="dz-tn j-count">{arch.items.length}/{arch.total}</span></h2>
          <label className="j-search"><span>Search</span><input type="search" value={arch.query} onChange={e => arch.setQuery(e.target.value)} placeholder="Title, presenter, track" /></label>
        </div>
        <div className="j-filters" role="group" aria-label="Filter archive">
          {FILTERS.map(f => <button key={f.id} type="button" aria-pressed={arch.filter === f.id} onClick={() => arch.setFilter(f.id)}>{f.label}</button>)}
          <button type="button" className="j-sort" onClick={() => arch.setNewestFirst(!arch.newestFirst)}>Year {arch.newestFirst ? "↓" : "↑"}</button>
        </div>
        {arch.items.length ? <Rows items={arch.items} openId={openId ?? null} onToggle={toggle} years /> : <p className="j-muted j-empty">Nothing matches “{arch.query}”.</p>}
      </section>
    </>
  );
}

function Editorial() {
  return (
    <>
      <h2 className="j-h2 j-h2--page">Editorial</h2>
      <div className="j-top j-top--ed">
        <section aria-labelledby="j-idx">
          <h3 className="j-label" id="j-idx">All writing and photography</h3>
          <ol className="j-ed">
            {articles.map(a => (
              <li key={a.slug}>
                <DLink to={href(C, "article", a.slug)} className="j-ed-a">
                  <span className="j-ed-img"><FixtureImage id={a.heroImage} alt="" tag={false} /></span>
                  <span className="j-ed-t">
                    <span className="j-li-k">{a.kind} · <span className="dz-tn">{fmtLongDate(a.date)}</span></span>
                    <span className="j-headline j-headline--s">{a.title}</span>
                    <span className="j-deck j-deck--s">{a.deck}</span>
                    <span className="j-credits">{a.authors.map(x => `${x.role} ${x.name}`).join("  ·  ")} · <span className="dz-tn">{a.readingMinutes}</span> min</span>
                  </span>
                </DLink>
              </li>
            ))}
          </ol>
        </section>
        <aside className="j-rail" aria-label="Issue contents">
          <section className="j-sec" aria-labelledby="j-ic">
            <h3 className="j-label" id="j-ic">Issue {issue.number} contents</h3>
            <ol className="j-toc">
              {issue.contents.map((c, i) => {
                const a = articleBySlug(c.slug)!;
                return <li key={c.slug}><DLink to={href(C, "article", a.slug)}><span className="dz-tn">{String(i + 1).padStart(2, "0")}</span><span className="j-toc-t">{a.title}<small>{a.kind}</small></span></DLink></li>;
              })}
            </ol>
          </section>
        </aside>
      </div>
    </>
  );
}

function Article({ slug }: { slug?: string }) {
  const a = articleBySlug(slug ?? "") ?? articles[0];
  const comp = a.companion ? byId(a.companion) : undefined;
  return (
    <article className="j-art">
      <header className="j-art-head">
        <p className="j-kicker">{a.kind}</p>
        <h2 className="j-art-title">{a.title}</h2>
        <p className="j-art-deck">{a.deck}</p>
        <dl className="j-byline">
          {a.authors.map(x => <div key={x.role + x.name}><dt>{x.role}</dt><dd>{x.name}</dd></div>)}
          <div><dt>Published</dt><dd className="dz-tn">{fmtLongDate(a.date)}</dd></div>
          <div><dt>Reading time</dt><dd className="dz-tn">{a.readingMinutes} min</dd></div>
        </dl>
      </header>
      <figure className="j-art-hero">
        <div className="j-art-hero-img"><FixtureImage id={a.heroImage} alt={a.heroCaption} /></div>
        <figcaption>{a.heroCaption}</figcaption>
      </figure>
      <div className="j-art-grid">
        <aside className="j-art-side">
          {comp && (
            <section className="j-comp" aria-label="Companion listening">
              <p className="j-label">Companion listening</p>
              <p className="j-comp-t">{comp.title}</p>
              <p className="j-muted">{comp.presenter} · <span className="dz-tn">{fmtDuration(comp.durationSec)}</span></p>
              <button type="button" className="dz-btn" onClick={() => player.playRecording(comp.id)}>Play recording</button>
            </section>
          )}
        </aside>
        <div className="j-art-main"><ArticleBody a={a} /></div>
      </div>
      <section className="j-related" aria-label="Related">
        <h3 className="j-label">Related</h3>
        <ul className="j-list">
          {a.related.map(id => {
            const r = byId(id), art = articleBySlug(id);
            if (r) return <li key={id}><DLink to={href(C, "radio", r.id)}><span className="j-li-k">{kindLabel(r)} recording · {pad(r.number)}</span><span className="j-li-t">{r.title}</span></DLink></li>;
            if (art) return <li key={id}><DLink to={href(C, "article", art.slug)}><span className="j-li-k">{art.kind}</span><span className="j-li-t">{art.title}</span></DLink></li>;
            return null;
          })}
        </ul>
      </section>
    </article>
  );
}

export default function JournalConcept({ route }: { route: Route }) {
  return (
    <div className="dz-j" style={cssVars(tokens.journal)}>
      <a className="dz-skip" href="#main">Skip to content</a>
      <Masthead view={route.view} />
      <AirBar />
      <main id="main" tabIndex={-1}>
        {route.view === "home" && <Home />}
        {route.view === "radio" && <Radio openId={route.id} />}
        {route.view === "editorial" && <Editorial />}
        {route.view === "article" && <Article slug={route.id} />}
      </main>
      <footer className="j-foot"><span>Enamorado Radio, San Antonio, TX</span><span>Concept C: development fixtures</span></footer>
    </div>
  );
}
