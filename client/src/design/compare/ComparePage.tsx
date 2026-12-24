import { useEffect, useMemo, useState } from "react";
import "./compare.css";
import { supplied } from "../myContent";

/**
 * /design — neutral review harness. Each concept loads in an iframe so its media queries respond
 * to the chosen device width (not the width of this page). Nothing here belongs to any concept.
 */
const CONCEPTS = [
  { id: "magazine", letter: "A", name: "The Independent Magazine", blurb: "Photography-led, asymmetrical, expressive." },
  { id: "archive", letter: "B", name: "The Digital Archive", blurb: "Warm paper, four columns, numbered expandable archive." },
  { id: "journal", letter: "C", name: "The Independent Radio Journal", blurb: "Hybrid: ivory and navy, fine rules, text-led listings." },
] as const;
const VIEWS = [
  { id: "home", label: "Homepage", path: "" },
  { id: "radio", label: "Radio + archive", path: "/radio" },
  { id: "entry", label: "Expanded entry", path: "/radio/006" },
  { id: "editorial", label: "Editorial index", path: "/editorial" },
  { id: "article", label: "Article", path: "/article/ines-calderon-in-conversation" },
  { id: "essay", label: "Essay", path: "/article/the-room-with-the-records" },
] as const;
const WIDTHS = [1440, 1280, 768, 390, 320] as const;
const STATES = ["", "loading", "offline", "unavailable", "archive"] as const;
const CONTENT = [{ v: "", l: "Full" }, { v: "launch", l: "Launch week" }, { v: "quiet", l: "Quiet fortnight" }];

const read = (k: string, d: string) => new URLSearchParams(window.location.search).get(k) ?? d;

export default function ComparePage() {
  const [concept, setConcept] = useState(read("c", "journal"));
  const [view, setView] = useState(read("v", "home"));
  const [width, setWidth] = useState(Number(read("w", "1440")));
  const [state, setState] = useState(read("player", ""));
  const [all, setAll] = useState(read("all", "") === "1");
  const [content, setContent] = useState(read("content", ""));
  const [avail, setAvail] = useState(1200);

  useEffect(() => {
    const on = () => setAvail(Math.max(320, window.innerWidth - 48));
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  useEffect(() => {
    const q = new URLSearchParams({ c: concept, v: view, w: String(width) });
    if (state) q.set("player", state);
    if (all) q.set("all", "1");
    if (content) q.set("content", content);
    window.history.replaceState(null, "", `/design?${q}`);
  }, [concept, view, width, state, all, content]);

  const path = VIEWS.find(v => v.id === view)!.path;
  const params = new URLSearchParams({ ...(state && { player: state }), ...(content && { content }) }).toString();
  const src = (c: string) => `/design/${c}${path}${params ? `?${params}` : ""}`;
  const shown = all ? CONCEPTS : CONCEPTS.filter(c => c.id === concept);
  const frameW = all ? Math.min(width, 520) : width;
  const slot = all ? Math.floor((avail - 32) / 3) : avail;
  const scale = Math.min(1, slot / frameW);
  const frameH = 900;

  const Seg = useMemo(
    () => function Seg<T extends string | number>({ label, value, set, options }: { label: string; value: T; set: (v: T) => void; options: { v: T; l: string }[] }) {
      return (
        <div className="cmp-seg" role="group" aria-label={label}>
          <span>{label}</span>
          {options.map(o => <button key={String(o.v)} type="button" aria-pressed={value === o.v} onClick={() => set(o.v)}>{o.l}</button>)}
        </div>
      );
    },
    [],
  );

  return (
    <div className="cmp">
      <header className="cmp-head">
        <div>
          <h1>Enamorado Radio — visual identity exploration</h1>
          <p>Three independent concepts on one shared fixture dataset. Development only. All names, images and recordings except Vol. 1 are fixtures unless you have supplied your own. No concept is selected.</p>
          <p>Your content: {supplied.length ? supplied.join(", ") : "none yet. Add files to client/src/design/my-content/ and reload."}</p>
        </div>
        <div className="cmp-tags">
          {CONCEPTS.map(c => <a key={c.id} href={`/design/${c.id}`} target="_blank" rel="noreferrer">Open {c.letter} full page ↗</a>)}
        </div>
      </header>

      <div className="cmp-ctl">
        <Seg label="Concept" value={all ? "all" : concept} set={(v: string) => (v === "all" ? setAll(true) : (setAll(false), setConcept(v)))}
          options={[...CONCEPTS.map(c => ({ v: c.id as string, l: `${c.letter} ${c.name.replace("The ", "")}` })), { v: "all", l: "Side by side" }]} />
        <Seg label="View" value={view} set={setView} options={VIEWS.map(v => ({ v: v.id as string, l: v.label }))} />
        <Seg label="Width" value={width} set={setWidth} options={WIDTHS.map(w => ({ v: w as number, l: String(w) }))} />
        <Seg label="Content" value={content} set={setContent} options={CONTENT} />
        <Seg label="Player" value={state} set={setState} options={STATES.map(s => ({ v: s as string, l: s || "live" }))} />
      </div>

      <div className={`cmp-stage${all ? " is-all" : ""}`}>
        {shown.map(c => (
          <figure key={c.id} className="cmp-frame" style={{ width: Math.round(frameW * scale) }}>
            <figcaption><strong>{c.letter}</strong> {c.name}<span>{c.blurb}</span></figcaption>
            <div className="cmp-clip" style={{ width: frameW * scale, height: frameH * scale }}>
              <iframe title={`${c.name} at ${frameW}px`} src={src(c.id)} width={frameW} height={frameH} style={{ transform: `scale(${scale})`, width: frameW, height: frameH }} />
            </div>
            <p className="cmp-note">{frameW}px{scale < 1 ? ` shown at ${Math.round(scale * 100)}%` : ""} · scroll inside the frame</p>
          </figure>
        ))}
      </div>
    </div>
  );
}
