import { lazy, Suspense, useEffect } from "react";
import { useLocation } from "wouter";
import { parse } from "./routing";
import "./reset.css";
import { applyContent, applyScenario, type Scenario } from "./content";
import { artworkUrl, audioUrl, myContent } from "./myContent";

// Applied once, before any concept loads.
applyContent(myContent, { artwork: artworkUrl, audio: audioUrl });
applyScenario((new URLSearchParams(window.location.search).get("content") || "full") as Scenario);

/**
 * Entry point for /design/*. Loaded only when the preview flag is on (dev, or
 * VITE_DESIGN_PREVIEW=true at build time), so none of this ships in a normal production build.
 * Each concept is its own lazy chunk with its own scoped stylesheet and fonts.
 */
const Magazine = lazy(() => import("./magazine/MagazineConcept"));
const Archive = lazy(() => import("./archive/ArchiveConcept"));
const Journal = lazy(() => import("./journal/JournalConcept"));
const Compare = lazy(() => import("./compare/ComparePage"));

export default function DesignPreview() {
  const [loc] = useLocation();
  const route = parse(loc);

  // Same-page anchors (#archive, #residents) after client-side navigation
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
    else window.scrollTo(0, 0);
  }, [loc, route.id]);

  useEffect(() => {
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex,nofollow";
    document.head.appendChild(robots);
    return () => robots.remove();
  }, []);

  return (
    <Suspense fallback={<div style={{ padding: 24, font: "13px system-ui" }}>Loading preview…</div>}>
      {route.concept === "compare" && <Compare />}
      {route.concept === "magazine" && <Magazine route={route} />}
      {route.concept === "archive" && <Archive route={route} />}
      {route.concept === "journal" && <Journal route={route} />}
    </Suspense>
  );
}
