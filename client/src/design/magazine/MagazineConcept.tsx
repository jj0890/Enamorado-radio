import { useEffect, useState } from "react";
import "@fontsource-variable/instrument-sans/wdth.css";
import "@fontsource-variable/source-serif-4/opsz.css";
import "@fontsource-variable/source-serif-4/opsz-italic.css";
import "./magazine.css";
import { articles, articleBySlug, issue, live, upcoming, residents, recordings, album, byId, fmtDuration, fmtLongDate, fmtRange, fmtTime, fmtWeekday, fmtWeekdayShort, type Recording } from "../fixtures";
import { FILTERS, kindLabel, pad, useArchive } from "../useArchive";
import { ArticleBody, DLink, EntryDetail, PlayerControls, playerLine, useNavigateKeepSearch, Wordmark } from "../shared";
import { FixtureImage } from "../FixtureImage";
import { href, type Route } from "../routing";
import { cssVars, tokens } from "../tokens";
import { player, usePlayer } from "../player";

const C = "magazine" as const;

function useColumns() {
  const calc = () => (window.innerWidth >= 1100 ? 3 : window.innerWidth >= 720 ? 2 : 1);
  const [n, setN] = useState(calc);
  useEffect(() => {
    const on = () => setN(calc());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return n;
}

function Header({ view }: { view: Route["view"] }) {
  const nav: [string, string, boolean][] = [
    ["Radio", href(C, "radio"), view === "radio"],
    ["Editorial", href(C, "editorial"), view === "editorial" || view === "article"],
    ["Archive", `${href(C, "radio")}#archive`, false],
    ["Residents", `${href(C)}#residents`, false],
  ];
  return (
    <header className="a-head">
      <DLink to={href(C)} className="a-mark"><Wordmark>Enamorado<br />Radio</Wordmark></DLink>
      <nav aria-label="Primary" className="a-nav">
        <ul>{nav.map(([l, to, cur]) => <li key={l}><DLink to={to} aria-current={cur ? "page" : undefined}>{l}</DLink></li>)}</ul>
      </nav>
      <span className="a-place">San Antonio, TX</span>
    </header>
  );
}

function PlayerBar() {
  const p = usePlayer();
  const line = playerLine(p);
  return (
    <div className="a-bar" role="region" aria-label="Player">
      <div className="a-bar-id">
        <span className="a-bar-k"><i className={`a-sq${line.kind === "warn" ? " is-off" : ""}`} aria-hidden />{p.mode === "archive" ? "Archive" : line.kind === "warn" ? "Off air" : "On air"}</span>
        <span className="a-bar-t">{line.title}</span>
        <span className="a-bar-s">{line.sub}</span>
      </div>
      <PlayerControls />
    </div>
  );
}

function Tile({ r, open, onToggle }: { r: Recording; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="a-tile" aria-expanded={open} aria-controls={`a-e-${r.id}`} onClick={onToggle}>
      <span className="a-tile-img"><FixtureImage id={r.fixtureImage} src={r.artwork} alt="" tag={false} /></span>
      <span className="a-tile-n dz-tn">{pad(r.number)} · {kindLabel(r)}</span>
      <span className="a-tile-t">{r.title}</span>
      <span className="a-tile-s">{r.presenter} · <span className="dz-tn">{fmtDuration(r.durationSec)}</span></span>
    </button>
  );
}

function Home() {
  const [feat, essay, photo] = articles;
  const picks = ["006", "004", "001"].flatMap(id => byId(id) ?? []);
  const mixes = recordings.filter(r => r.kind === "community");
  const p = usePlayer();
  const line = playerLine(p);
  return (
    <>
      <section className="a-hero" aria-labelledby="a-h1">
        <div className="a-hero-img"><FixtureImage id={feat.heroImage} alt={feat.heroCaption} /></div>
        <div className="a-hero-panel">
          <p className="a-kicker">{feat.kind}</p>
          <h1 className="a-display" id="a-h1"><DLink to={href(C, "article", feat.slug)}>{feat.title}</DLink></h1>
          <p className="a-deck">{feat.deck}</p>
          <p className="a-credits">{feat.authors.map(a => `${a.role} ${a.name}`).join("  ·  ")}</p>
          <DLink to={href(C, "article", feat.slug)} className="a-link">Read the interview</DLink>
        </div>
      </section>

      <section className="a-onair" aria-label="On air">
        <span className="a-onair-k"><i className={`a-sq${line.kind === "warn" ? " is-off" : ""}`} aria-hidden />On air</span>
        <span className="a-onair-t">{live.programme}<em> with {live.presenter}</em></span>
        <span className="a-onair-time dz-tn">{fmtRange(live.start, live.end)} CT</span>
        <button type="button" className="a-link a-link--btn" onClick={() => player.toggle()}>{p.status === "playing" && p.mode === "live" ? "Pause" : "Listen live"}</button>
      </section>

      <section className="a-pair" aria-label="More from the issue">
        {essay && <article className="a-essay">
          <div className="a-essay-img"><FixtureImage id="p3" alt={essay.heroCaption} style={{ aspectRatio: "4 / 5" }} /></div>
          <p className="a-kicker">{essay.kind}</p>
          <h2 className="a-title"><DLink to={href(C, "article", essay.slug)}>{essay.title}</DLink></h2>
          <p className="a-deck a-deck--s">{essay.deck}</p>
        </article>}
        {photo && <article className="a-photo">
          <div className="a-photo-img"><FixtureImage id={photo.heroImage} alt={photo.heroCaption} /></div>
          <p className="a-kicker">{photo.kind}</p>
          <h2 className="a-title"><DLink to={href(C, "article", photo.slug)}>{photo.title}</DLink></h2>
          <p className="a-deck a-deck--s">{photo.deck}</p>
        </article>}
      </section>

      <section className="a-listen" aria-labelledby="a-lh">
        <div className="a-sec-h"><h2 id="a-lh">From the archive</h2><DLink to={href(C, "radio")} className="a-link">All {recordings.length} recordings</DLink></div>
        <div className="a-listen-grid">
          <figure className="a-album">
            <div className="a-album-img"><FixtureImage id={album.image} alt={`${album.title} cover`} /></div>
            <figcaption><span className="a-kicker">Album recommendation</span><strong>{album.title}</strong>{album.artist}, {album.year}<br /><span className="a-muted">{album.note}</span></figcaption>
          </figure>
          <ul className="a-picks">
            {picks.map(r => (
              <li key={r.id}>
                <DLink to={href(C, "radio", r.id)} className="a-pick">
                  <span className="a-pick-img"><FixtureImage id={r.fixtureImage} src={r.artwork} alt="" tag={false} /></span>
                  <span className="a-pick-n dz-tn">{pad(r.number)}</span>
                  <span className="a-pick-t">{r.title}</span>
                  <span className="a-pick-s">{r.presenter} · <span className="dz-tn">{fmtDuration(r.durationSec)}</span></span>
                </DLink>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="a-cols" aria-label="Community and residents">
        <div>
          <h2 className="a-sec-s" id="community">Community mixes</h2>
          <ul className="a-list">
            {!mixes.length && <li><span className="a-muted">Community mixes will appear here. Send us one.</span></li>}
            {mixes.map(r => (
              <li key={r.id}><button type="button" onClick={() => player.playRecording(r.id)}><span>{r.title}<small>{r.presenter}</small></span><span className="dz-tn">{fmtDuration(r.durationSec)}</span></button></li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="a-sec-s" id="residents">Residents</h2>
          <ul className="a-list a-list--people">
            {residents.map(r => <li key={r.id}><span><strong>{r.name}</strong><small>{r.role}</small><span className="a-muted">{r.bio}</span></span></li>)}
          </ul>
        </div>
        <div>
          <h2 className="a-sec-s">This week</h2>
          <ul className="a-list">
            {!upcoming.length && <li><span className="a-muted">Nothing scheduled yet.</span></li>}
            {upcoming.map(b => <li key={b.id}><span className="a-time dz-tn">{fmtWeekdayShort(b.start)} {fmtTime(b.start)}</span><span>{b.programme}<small>{b.presenter}</small></span></li>)}
          </ul>
        </div>
      </section>
    </>
  );
}

function Radio({ openId }: { openId?: string }) {
  const arch = useArchive();
  const cols = useColumns();
  const nav = useNavigateKeepSearch();
  const toggle = (id: string) => nav(openId === id ? href(C, "radio") : href(C, "radio", id));
  const p = usePlayer();
  const line = playerLine(p);
  const nodes: React.ReactNode[] = [];
  arch.items.forEach((r, i) => {
    nodes.push(<Tile key={r.id} r={r} open={openId === r.id} onToggle={() => toggle(r.id)} />);
    const rowEnd = (i + 1) % cols === 0 || i === arch.items.length - 1;
    if (rowEnd) {
      const openInRow = arch.items.slice(i - (i % cols), i + 1).find(x => x.id === openId);
      if (openInRow) nodes.push(<div key={`d-${openInRow.id}`} id={`a-e-${openInRow.id}`} role="region" aria-label={openInRow.title} className="a-detail"><EntryDetail r={openInRow} concept={C} /></div>);
    }
  });
  return (
    <>
      <section className="a-live">
        <div className="a-live-img"><FixtureImage id="h4" alt="Fixture photograph of the studio window" /></div>
        <div className="a-live-panel">
          <p className="a-kicker"><i className={`a-sq${line.kind === "warn" ? " is-off" : ""}`} aria-hidden />{line.kind === "warn" ? line.title : "On air now"}</p>
          <h1 className="a-display a-display--m">{line.title}</h1>
          <p className="a-deck">{line.sub}</p>
          {p.mode === "live" && line.kind !== "warn" && <p className="a-np">Now playing<br /><strong>{live.nowPlaying.artist}</strong>, {live.nowPlaying.title}</p>}
        </div>
        <ol className="a-next" aria-label="Upcoming broadcasts">
          {!upcoming.length && <li><span className="a-next-p">Nothing scheduled yet. The archive plays in the meantime.</span></li>}
          {upcoming.map(b => (
            <li key={b.id}>
              <span className="a-next-d">{fmtWeekdayShort(b.start)}</span>
              <span className="a-next-t dz-tn">{fmtTime(b.start)}</span>
              <span className="a-next-p">{b.programme}<small>{b.presenter}</small></span>
            </li>
          ))}
        </ol>
      </section>

      <section className="a-arch" id="archive" aria-labelledby="a-ah">
        <div className="a-sec-h"><h2 id="a-ah">Archive <span className="a-muted dz-tn">{arch.items.length}/{arch.total}</span></h2>
          <label className="a-search"><span className="a-vh">Search the archive</span><input type="search" value={arch.query} onChange={e => arch.setQuery(e.target.value)} placeholder="Search title, presenter, track" /></label>
        </div>
        <div className="a-filters" role="group" aria-label="Filter archive">
          {FILTERS.map(f => <button key={f.id} type="button" aria-pressed={arch.filter === f.id} onClick={() => arch.setFilter(f.id)}>{f.label}</button>)}
          <button type="button" onClick={() => arch.setNewestFirst(!arch.newestFirst)}>{arch.newestFirst ? "Newest first" : "Oldest first"}</button>
        </div>
        {arch.items.length ? <div className="a-tiles">{nodes}</div> : <p className="a-muted a-empty">Nothing matches “{arch.query}”.</p>}
      </section>
    </>
  );
}

function Editorial() {
  const [lead, ...rest] = articles;
  return (
    <>
      <section className="a-ed-lead" aria-labelledby="a-edh">
        <div className="a-ed-lead-img"><FixtureImage id={lead.heroImage} alt={lead.heroCaption} /></div>
        <div className="a-ed-lead-t">
          <p className="a-kicker">{lead.kind}</p>
          <h1 className="a-display a-display--m" id="a-edh"><DLink to={href(C, "article", lead.slug)}>{lead.title}</DLink></h1>
          <p className="a-deck">{lead.deck}</p>
          <p className="a-credits"><span className="dz-tn">{lead.readingMinutes}</span> min · {fmtLongDate(lead.date)}</p>
        </div>
      </section>
      <section className="a-ed-rest">
        {rest.map((a, i) => (
          <article key={a.slug} className={`a-ed-item${i % 2 ? " is-flip" : ""}`}>
            <div className="a-ed-item-img"><FixtureImage id={a.heroImage} alt={a.heroCaption} /></div>
            <div>
              <p className="a-kicker">{a.kind}</p>
              <h2 className="a-title"><DLink to={href(C, "article", a.slug)}>{a.title}</DLink></h2>
              <p className="a-deck a-deck--s">{a.deck}</p>
              <p className="a-credits"><span className="dz-tn">{a.readingMinutes}</span> min · {fmtLongDate(a.date)}</p>
            </div>
          </article>
        ))}
      </section>
      <section className="a-issue" aria-labelledby="a-ih">
        <h2 id="a-ih">Issue {issue.number}</h2>
        <ol>
          {issue.contents.map((c, i) => {
            const a = articleBySlug(c.slug)!;
            return <li key={c.slug}><DLink to={href(C, "article", a.slug)}><span className="a-issue-n dz-tn">{String(i + 1).padStart(2, "0")}</span><span className="a-issue-t">{a.title}</span><span className="a-issue-k">{a.kind}</span></DLink></li>;
          })}
        </ol>
      </section>
    </>
  );
}

function Article({ slug }: { slug?: string }) {
  const a = articleBySlug(slug ?? "") ?? articles[0];
  const comp = a.companion ? byId(a.companion) : undefined;
  return (
    <article className="a-art">
      <header className="a-art-hero">
        <div className="a-art-hero-img"><FixtureImage id={a.heroImage} alt={a.heroCaption} /></div>
        <div className="a-art-panel">
          <p className="a-kicker">{a.kind}</p>
          <h1 className="a-display">{a.title}</h1>
          <p className="a-deck">{a.deck}</p>
        </div>
      </header>
      <div className="a-art-meta">
        <span>{a.authors.map(x => `${x.role} ${x.name}`).join("  ·  ")}</span>
        <span className="dz-tn">{fmtLongDate(a.date)}</span>
        <span><span className="dz-tn">{a.readingMinutes}</span> min read</span>
      </div>
      <div className="a-art-grid">
        <aside className="a-art-side">
          <p className="a-kicker">{a.authors[0].role}</p><p>{a.authors[0].name}</p>
          <p className="a-muted">Fixture contributor profile. A short biography and links appear here.</p>
        </aside>
        <div className="a-art-main"><ArticleBody a={a} /></div>
      </div>
      {comp && (
        <section className="a-comp" aria-label="Companion listening">
          <p className="a-kicker">Companion listening</p>
          <p className="a-comp-t">{comp.title}</p>
          <p className="a-comp-s">{comp.presenter} · <span className="dz-tn">{fmtDuration(comp.durationSec)}</span></p>
          <button type="button" className="a-link a-link--btn" onClick={() => player.playRecording(comp.id)}>Play recording</button>
        </section>
      )}
      <section className="a-related" aria-label="Related">
        <h2 className="a-sec-s">Related</h2>
        <ul className="a-list">
          {a.related.map(id => {
            const r = byId(id), art = articleBySlug(id);
            if (r) return <li key={id}><DLink to={href(C, "radio", r.id)}><span>{pad(r.number)} {r.title}<small>{kindLabel(r)} recording</small></span></DLink></li>;
            if (art) return <li key={id}><DLink to={href(C, "article", art.slug)}><span>{art.title}<small>{art.kind}</small></span></DLink></li>;
            return null;
          })}
        </ul>
      </section>
    </article>
  );
}

export default function MagazineConcept({ route }: { route: Route }) {
  return (
    <div className="dz-a" style={cssVars(tokens.magazine)}>
      <a className="dz-skip" href="#main">Skip to content</a>
      <Header view={route.view} />
      <main id="main" tabIndex={-1}>
        {route.view === "home" && <Home />}
        {route.view === "radio" && <Radio openId={route.id} />}
        {route.view === "editorial" && <Editorial />}
        {route.view === "article" && <Article slug={route.id} />}
      </main>
      <footer className="a-foot"><span>Enamorado Radio, San Antonio, TX</span><span>Concept A: development fixtures</span></footer>
      <PlayerBar />
    </div>
  );
}
