export type ImageCaptions = Record<string, { caption?: string; altText?: string }> | null | undefined;

/** An article's gallery, each photo with its own caption. */
export function ArticlePhotos({ images, coverImage, imageCaptions, title }: {
  images?: (string | null)[] | null;
  coverImage?: string | null;
  imageCaptions?: ImageCaptions;
  title: string;
}) {
  const photos = (images ?? []).filter((src): src is string => !!src && src !== coverImage);
  if (!photos.length) return null;
  return (
    <section aria-label="Photography" className={`my-10 grid gap-4 ${photos.length > 1 ? "sm:grid-cols-2" : ""}`}>
      {photos.map((src) => (
        <figure key={src}>
          <img src={src} alt={imageCaptions?.[src]?.altText || title} loading="lazy" className="w-full h-auto" />
          <PhotoCaption url={src} imageCaptions={imageCaptions} />
        </figure>
      ))}
    </section>
  );
}

export function PhotoCaption({ url, imageCaptions }: { url: string; imageCaptions?: ImageCaptions }) {
  const caption = imageCaptions?.[url]?.caption;
  return caption
    ? <figcaption className="mt-1.5 font-mono text-xs opacity-70 normal-case">{caption}</figcaption>
    : null;
}

/** Production credits and the cover caption, under an article. */
export function ArticleCredits({ coverImage, imageCaptions, credits, className = "" }: {
  className?: string;
  coverImage?: string | null;
  imageCaptions?: ImageCaptions;
  credits?: Record<string, string> | null;
}) {
  const caption = coverImage ? imageCaptions?.[coverImage]?.caption : "";
  const named = Object.entries(credits ?? {}).filter(([, name]) => name?.trim());
  if (!caption && !named.length) return null;
  return (
    <dl data-testid="article-credits" className={`mt-10 pt-6 border-t border-current/20 font-mono text-xs uppercase tracking-widest space-y-1 ${className}`}>
      {caption && <div className="flex gap-2"><dt className="opacity-60">Cover:</dt><dd className="normal-case tracking-normal">{caption}</dd></div>}
      {named.map(([role, name]) => (
        <div key={role} className="flex gap-2"><dt className="opacity-60">{role === "mua" ? "Makeup" : role}:</dt><dd>{name}</dd></div>
      ))}
    </dl>
  );
}
