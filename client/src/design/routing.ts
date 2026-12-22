import type { ConceptId } from "./tokens";

export type View = "home" | "radio" | "editorial" | "article";
export interface Route { concept: ConceptId | "compare"; view: View; id?: string }

/** /design, /design/:concept, /design/:concept/radio[/:id], /design/:concept/editorial, /design/:concept/article/:slug */
export function parse(pathname: string): Route {
  const parts = pathname.replace(/^\/design\/?/, "").split("/").filter(Boolean);
  const [c, v, id] = parts;
  if (c !== "magazine" && c !== "archive" && c !== "journal") return { concept: "compare", view: "home" };
  if (v === "radio") return { concept: c, view: "radio", id };
  if (v === "editorial") return { concept: c, view: "editorial" };
  if (v === "article") return { concept: c, view: "article", id };
  return { concept: c, view: "home" };
}

export const href = (concept: ConceptId, view: View = "home", id?: string) =>
  `/design/${concept}${view === "home" ? "" : `/${view}`}${id ? `/${id}` : ""}`;
