/** Finds whatever you have put in ./my-content. Every file is optional and none are committed. */
import type { MyContent } from "./content";

const json = import.meta.glob<MyContent>("./my-content/content.json", { eager: true, import: "default" });
const text = import.meta.glob<string>("./my-content/article.txt", { eager: true, query: "?raw", import: "default" });
const assets = import.meta.glob<string>("./my-content/*.{jpg,jpeg,png,webp,svg,mp3}", { eager: true, query: "?url", import: "default" });

const asset = (name: string) => Object.entries(assets).find(([path]) => path.split("/").pop()!.replace(/\.[^.]+$/, "").toLowerCase() === name)?.[1];

export const myContent: MyContent = { ...Object.values(json)[0], articleText: Object.values(text)[0] };
export const logoUrl = asset("logo");
export const artworkUrl = asset("artwork");
export const audioUrl = asset("mix");
const photos = [asset("photo-1"), asset("photo-2"), asset("photo-3")];
/** Your photos stand in for the first three editorial photographs. */
export const photoFor = (id: string) => photos[["h1", "h2", "h3"].indexOf(id)];

export const supplied = [
  Object.values(json).length && "details",
  myContent.articleText && "article",
  photos.filter(Boolean).length && `${photos.filter(Boolean).length} photo(s)`,
  artworkUrl && "artwork",
  audioUrl && "audio",
  logoUrl && "logo",
].filter(Boolean) as string[];
