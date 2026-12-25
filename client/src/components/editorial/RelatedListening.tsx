import { Link } from "wouter";

export interface ListeningItem { type: "mix" | "episode" | "album"; id: number; title: string; coverImage?: string }

const href = (item: ListeningItem) =>
  item.type === "episode" ? `/episode/${item.id}` : item.type === "mix" ? `/community/${item.id}` : "/albums";

/** Music an editor attached to an article. Takes its colours from the page around it. */
export default function RelatedListening({ items, className = "mt-14 pb-16" }: { items?: ListeningItem[] | null; className?: string }) {
  if (!items?.length) return null;
  return (
    <section className={className} data-testid="related-listening">
      <p className="font-mono text-[10px] uppercase tracking-widest opacity-60 border-t border-current/20 pt-6 mb-2">Related listening</p>
      <ul className="divide-y divide-current/10">
        {items.map(item => (
          <li key={`${item.type}-${item.id}`}>
            <Link href={href(item)} className="flex items-center gap-3 py-3 group no-underline">
              {item.coverImage
                ? <img src={item.coverImage} alt="" className="w-10 h-10 object-cover shrink-0" />
                : <span className="w-10 h-10 shrink-0 bg-current/10" />}
              <span className="flex-1 min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-widest opacity-60 block">{item.type}</span>
                <span className="font-display font-700 uppercase text-sm leading-tight truncate block group-hover:underline">{item.title}</span>
              </span>
              <span className="font-mono text-xs shrink-0" aria-hidden>→</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
