/** Production credits and the cover caption, under an article. */
export function ArticleCredits({ coverImage, imageCaptions, credits }: {
  coverImage?: string | null;
  imageCaptions?: Record<string, { caption?: string }> | null;
  credits?: Record<string, string> | null;
}) {
  const caption = coverImage ? imageCaptions?.[coverImage]?.caption : "";
  const named = Object.entries(credits ?? {}).filter(([, name]) => name?.trim());
  if (!caption && !named.length) return null;
  return (
    <dl className="mt-10 pt-6 border-t border-paper-border font-mono text-xs uppercase tracking-widest text-ink-faint space-y-1">
      {caption && <div className="flex gap-2"><dt>Cover:</dt><dd className="text-ink-muted normal-case tracking-normal">{caption}</dd></div>}
      {named.map(([role, name]) => (
        <div key={role} className="flex gap-2"><dt>{role === "mua" ? "Makeup" : role}:</dt><dd className="text-ink-muted">{name}</dd></div>
      ))}
    </dl>
  );
}
