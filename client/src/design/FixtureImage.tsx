import { useId } from "react";
import { photoFor } from "./myContent";

/**
 * Clearly labelled development fixture standing in for photography. It is deliberately
 * abstract so no one mistakes it for a real photograph; every instance carries a tag.
 * Real artwork is passed through `src` instead.
 */
const SCENES: Record<string, { sky: string; glow: string; ground: string; b1: string; b2: string; win: string }> = {
  p1: { sky: "#32465c", glow: "#d9a066", ground: "#10151b", b1: "#1c2631", b2: "#26323f", win: "#f2cf8a" },
  p2: { sky: "#b8a98a", glow: "#e8dcc0", ground: "#5b4c36", b1: "#8a7656", b2: "#6e5d42", win: "#f6efde" },
  p3: { sky: "#7d3a2c", glow: "#e59a6d", ground: "#241210", b1: "#3b1d18", b2: "#4e2a22", win: "#ffd9a8" },
  p4: { sky: "#1f3548", glow: "#6a93ad", ground: "#0b1219", b1: "#152433", b2: "#1d3144", win: "#a8d4ea" },
  p5: { sky: "#6c7a52", glow: "#cfd8a8", ground: "#27301c", b1: "#3f4a2c", b2: "#505c38", win: "#f2f5d9" },
  p6: { sky: "#2a2a30", glow: "#8d8d99", ground: "#0c0c0f", b1: "#16161b", b2: "#202027", win: "#e8e8f0" },
};
const ALIAS: Record<string, string> = { h1: "p1", h2: "p3", h3: "p5", h4: "p4", h5: "p6", h6: "p2" };

function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296);
}

export function FixtureImage({
  id, alt, src, tag = true, className = "", style,
}: { id: string; alt: string; src?: string; tag?: boolean; className?: string; style?: React.CSSProperties }) {
  const uid = useId().replace(/:/g, "");
  src ??= photoFor(id);
  if (src) {
    return <img src={src} alt={alt} className={className} style={{ objectFit: "cover", width: "100%", height: "100%", display: "block", ...style }} loading="lazy" />;
  }
  const key = ALIAS[id] ?? id;
  const sc = SCENES[key] ?? SCENES.p1;
  const r = rng(id);
  const horizon = 118 + r() * 14;
  const blocks = Array.from({ length: 6 }, (_, i) => {
    const w = 26 + r() * 40, h = 30 + r() * 70, x = i * 52 + r() * 14 - 8;
    return { x, w, h, y: horizon - h, fill: i % 2 ? sc.b1 : sc.b2 };
  });
  const lit = blocks.flatMap((b, bi) =>
    Array.from({ length: 5 }, (_, k) => ({ x: b.x + 5 + (k % 3) * 10, y: b.y + 8 + Math.floor(k / 3) * 14 + r() * 3, on: r() > 0.5 && bi >= 0 })).filter(w => w.on && w.x < b.x + b.w - 6),
  );
  return (
    <div className={className} style={{ position: "relative", overflow: "hidden", width: "100%", height: "100%", ...style }} data-fixture={id}>
      <svg viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice" role="img" aria-label={alt} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
        <defs>
          <filter id={`g${uid}`} x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" />
            <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.5 0" />
          </filter>
        </defs>
        <rect width="300" height="200" fill={sc.sky} />
        <rect y={horizon - 40} width="300" height="60" fill={sc.glow} opacity="0.35" />
        <circle cx={60 + r() * 180} cy={horizon - 34} r={9 + r() * 10} fill={sc.glow} opacity="0.9" />
        {blocks.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h + 80} fill={b.fill} />)}
        {lit.map((w, i) => <rect key={i} x={w.x} y={w.y} width="4" height="6" fill={sc.win} opacity="0.85" />)}
        <rect y={horizon} width="300" height="90" fill={sc.ground} />
        <rect width="300" height="200" filter={`url(#g${uid})`} opacity="0.35" />
      </svg>
      {tag && (
        <span style={{ position: "absolute", left: 8, bottom: 8, font: "500 10px/1 ui-monospace, Menlo, monospace", letterSpacing: ".06em", textTransform: "uppercase", color: "#fff", background: "rgba(0,0,0,.62)", padding: "4px 6px" }}>
          Fixture · {id}
        </span>
      )}
    </div>
  );
}
