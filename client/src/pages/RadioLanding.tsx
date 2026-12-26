import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Play, Pause, Radio, Calendar, Users, Search } from "lucide-react";
import Navigation from "@/components/Navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAudio } from "@/providers/AudioProvider";
import { STATION_TZ } from "@shared/stationTime";

// Every section below is driven by the live API; nothing on this page is hardcoded content.

interface EpisodeItem {
  id: number;
  title: string;
  description?: string | null;
  hostName: string;
  seriesTitle?: string | null;
  airDate: string;
  duration: number; // seconds
  artworkUrl?: string | null;
  genre?: string | null;
  tags?: string[] | null;
  isFeatured?: boolean | null;
  status?: string;
}

interface ScheduleItem {
  id: number;
  title: string;
  hostName: string;
  scheduledAt: string;
  duration: number; // minutes
  status: "aired" | "live" | "upcoming" | "past";
}

interface PublicResident {
  id: number;
  displayName: string;
  showTitle: string | null;
  showDescription: string | null;
  bio: string | null;
  avatarUrl: string | null;
  genres: string[];
  socialLinks: Record<string, string>;
}

interface CommunityMix {
  type: "mix" | "episode" | "guide" | "playlist";
  id: number;
  title: string;
  name?: string | null;
  handle?: string | null;
  artworkUrl?: string | null;
  genre?: string | null;
  about?: string | null;
}

interface NowPlayingEnhanced {
  track?: { artist?: string; title?: string; artwork?: string };
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const fmtMinutes = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))} min`;

const fmtSlot = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: STATION_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " CT";

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="border border-white/10 rounded-lg p-10 text-center text-white/60 text-sm">{children}</div>
  );
}

function Artwork({ src, alt, className = "" }: { src?: string | null; alt: string; className?: string }) {
  return src ? (
    <img src={src} alt={alt} loading="lazy" className={`object-cover ${className}`} />
  ) : (
    <div className={`bg-white/5 flex items-center justify-center ${className}`}>
      <Radio className="w-6 h-6 text-white/30" />
    </div>
  );
}

function EpisodeCard({ ep }: { ep: EpisodeItem }) {
  return (
    <Link href={`/episode/${ep.id}`}>
      <article className="group cursor-pointer border border-white/10 rounded-lg overflow-hidden bg-black/40 hover:bg-black/60 transition-colors h-full">
        <div className="relative aspect-[4/3]">
          <Artwork src={ep.artworkUrl} alt="" className="absolute inset-0 w-full h-full" />
          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30">
            <div className="w-14 h-14 rounded-full bg-black/60 flex items-center justify-center">
              <Play className="w-5 h-5 text-white ml-0.5" />
            </div>
          </div>
          <Badge variant="secondary" className="absolute top-3 left-3 bg-black/70 text-white text-xs">
            {fmtMinutes(ep.duration)}
          </Badge>
        </div>
        <div className="p-4">
          <div className="text-xs text-white/50 mb-1">
            {fmtDate(ep.airDate)}
            {ep.seriesTitle ? ` · ${ep.seriesTitle}` : ""}
          </div>
          <h3 className="font-semibold text-white mb-1 leading-snug">{ep.title}</h3>
          <div className="text-white/60 text-sm">{ep.hostName}</div>
          {ep.tags && ep.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-3">
              {ep.tags.slice(0, 3).map(tag => (
                <Badge key={tag} variant="outline" className="text-xs border-white/20 text-white/70">
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </div>
      </article>
    </Link>
  );
}

export default function RadioLanding() {
  const { state, actions } = useAudio();
  const [tab, setTab] = useState("latest");
  const [search, setSearch] = useState("");
  const [genre, setGenre] = useState<string | null>(null);
  const [shown, setShown] = useState(24);

  const { data: episodes = [], isLoading: episodesLoading } = useQuery<EpisodeItem[]>({
    queryKey: ["/api/episodes"],
  });
  const { data: schedule = [] } = useQuery<ScheduleItem[]>({ queryKey: ["/api/schedule"] });
  const { data: residents = [] } = useQuery<PublicResident[]>({ queryKey: ["/api/public/residents"] });
  const { data: community = [] } = useQuery<CommunityMix[]>({
    queryKey: ["/api/community", { type: "mix", limit: 12 }],
    queryFn: async () => {
      const res = await fetch("/api/community?type=mix&limit=12&sort=recent");
      if (!res.ok) throw new Error("Failed to load community mixes");
      return res.json();
    },
  });
  const { data: nowPlaying, isError: stationFailed } = useQuery<NowPlayingEnhanced>({
    queryKey: ["/api/nowplaying-enhanced"],
    refetchInterval: 20_000,
  });

  const published = useMemo(
    () =>
      episodes
        .filter(e => !e.status || e.status === "published" || e.status === "featured")
        .sort((a, b) => new Date(b.airDate).getTime() - new Date(a.airDate).getTime()),
    [episodes],
  );
  const featured = published.filter(e => e.isFeatured).slice(0, 4);
  const latest = published.slice(0, 8);

  const genres = useMemo(
    () => Array.from(new Set(published.map(e => e.genre).filter((g): g is string => Boolean(g)))).sort(),
    [published],
  );
  const archive = useMemo(() => {
    const q = search.trim().toLowerCase();
    return published.filter(
      e =>
        (!genre || e.genre === genre) &&
        (!q || [e.title, e.hostName, e.seriesTitle, e.description].some(f => f?.toLowerCase().includes(q))),
    );
  }, [published, search, genre]);

  const upcoming = schedule.filter(s => s.status !== "aired" && s.status !== "past");

  const livePlaying = state.status === "playing" && (state.src ?? "").includes("/stream.mp3");
  const toggleLive = () => (livePlaying ? actions.pause() : actions.play("/stream.mp3"));
  // "On air" only when the station says it is playing something
  const reported = nowPlaying?.track;
  const onAir = !stationFailed && !!reported?.title && reported.title !== "Station Offline";
  const track = onAir ? reported : undefined;

  return (
    <div className="min-h-screen bg-black text-white">
      <Navigation />

      {/* Live now — the one thing the page is for */}
      <section className="border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 py-10 flex flex-col md:flex-row md:items-center gap-8">
          <Artwork src={track?.artwork} alt="" className="w-32 h-32 rounded-lg shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-2">
              <span className={`w-2 h-2 rounded-full ${onAir ? "bg-red-500 animate-pulse" : "bg-white/30"}`} />
              <span className="text-xs font-mono tracking-widest text-white/70">{onAir ? "ON AIR" : "OFF AIR"}</span>
            </div>
            <h1 className="text-2xl md:text-4xl font-bold tracking-tight truncate">
              {track?.title || "Enamorado Radio"}
            </h1>
            <p className="text-white/60 mt-1 truncate">{track?.artist || "Independent music from San Antonio"}</p>
          </div>
          <Button onClick={toggleLive} size="lg" className="bg-white text-black hover:bg-white/90 shrink-0">
            {livePlaying ? <Pause className="w-4 h-4 mr-2" /> : <Play className="w-4 h-4 mr-2" />}
            {livePlaying ? "Pause" : "Listen live"}
          </Button>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 py-8">
        <Tabs value={tab} onValueChange={setTab} className="w-full">
          <TabsList className="grid w-full grid-cols-2 sm:grid-cols-5 h-auto bg-white/5 border border-white/10 rounded-lg p-1">
            {[
              ["latest", "LATEST"],
              ["schedule", "SCHEDULE"],
              ["residents", "RESIDENTS"],
              ["community", "COMMUNITY MIXES"],
              ["archive", "ARCHIVE"],
            ].map(([value, label]) => (
              <TabsTrigger key={value} value={value} className="text-white/60 data-[state=active]:bg-white/15 data-[state=active]:text-white">
                {label}
              </TabsTrigger>
            ))}
          </TabsList>

          {/* Latest + featured episodes */}
          <TabsContent value="latest" className="mt-8 space-y-12">
            {featured.length > 0 && (
              <section>
                <h2 className="text-xl font-bold text-white mb-1">STAFF SELECTIONS</h2>
                <p className="text-white/60 text-sm mb-6">Episodes the Enamorado team has marked as featured.</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  {featured.map(ep => (
                    <EpisodeCard key={ep.id} ep={ep} />
                  ))}
                </div>
              </section>
            )}
            <section>
              <div className="flex items-end justify-between mb-6">
                <h2 className="text-xl font-bold text-white">RECENT EPISODES</h2>
                <button className="text-sm text-white/70 hover:text-white underline" onClick={() => setTab("archive")}>
                  Browse the archive
                </button>
              </div>
              {episodesLoading ? (
                <Empty>Loading episodes…</Empty>
              ) : latest.length === 0 ? (
                <Empty>No episodes have been published yet.</Empty>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  {latest.map(ep => (
                    <EpisodeCard key={ep.id} ep={ep} />
                  ))}
                </div>
              )}
            </section>
          </TabsContent>

          {/* Schedule from scheduled/aired submissions */}
          <TabsContent value="schedule" className="mt-8">
            <h2 className="text-xl font-bold text-white mb-1">SCHEDULE</h2>
            <p className="text-white/60 text-sm mb-6">Upcoming broadcasts, in Central Time.</p>
            {upcoming.length === 0 ? (
              <Empty>
                <Calendar className="w-8 h-8 mx-auto mb-3 text-white/30" />
                Nothing is scheduled right now. Check back soon, or{" "}
                <button className="underline" onClick={() => setTab("archive")}>
                  listen back to the archive
                </button>
                .
              </Empty>
            ) : (
              <div className="border border-white/10 rounded-lg divide-y divide-white/10">
                {upcoming.map(item => (
                  <div key={item.id} className="flex items-center justify-between gap-4 p-4">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{item.title}</div>
                      <div className="text-white/60 text-sm">{item.hostName}</div>
                    </div>
                    <div className="text-right shrink-0">
                      {item.status === "live" ? (
                        <Badge variant="destructive">LIVE</Badge>
                      ) : (
                        <span className="text-sm text-white/70 font-mono">{fmtSlot(item.scheduledAt)}</span>
                      )}
                      <div className="text-xs text-white/40">{item.duration} min</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4">
              <Link href="/schedule">
                <span className="text-sm text-white/70 hover:text-white underline cursor-pointer">Full schedule page</span>
              </Link>
            </div>
          </TabsContent>

          {/* Residents from the public roster endpoint */}
          <TabsContent value="residents" className="mt-8">
            <h2 className="text-xl font-bold text-white mb-1">RESIDENTS</h2>
            <p className="text-white/60 text-sm mb-6">The voices behind Enamorado Radio.</p>
            {residents.length === 0 ? (
              <Empty>
                <Users className="w-8 h-8 mx-auto mb-3 text-white/30" />
                The resident roster is being updated.
              </Empty>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {residents.map(r => (
                  <article key={r.id} className="border border-white/10 rounded-lg p-6 bg-black/40 flex gap-4">
                    <Artwork src={r.avatarUrl} alt={r.displayName} className="w-16 h-16 rounded-lg shrink-0" />
                    <div className="min-w-0">
                      <h3 className="font-bold">{r.displayName}</h3>
                      {r.showTitle && <div className="text-white/80 text-sm font-semibold mb-2">{r.showTitle}</div>}
                      {(r.showDescription || r.bio) && (
                        <p className="text-white/60 text-sm mb-3">{r.showDescription || r.bio}</p>
                      )}
                      <div className="flex flex-wrap gap-1">
                        {r.genres.map(g => (
                          <Badge key={g} variant="outline" className="text-xs border-white/20 text-white/70">
                            {g}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </TabsContent>

          {/* Approved/featured community mixes */}
          <TabsContent value="community" className="mt-8">
            <h2 className="text-xl font-bold text-white mb-1">COMMUNITY MIXES</h2>
            <p className="text-white/60 text-sm mb-6">Recent mixes approved from community submissions.</p>
            {community.length === 0 ? (
              <Empty>No community mixes have been approved yet.</Empty>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {community.map(m => (
                  <Link key={m.id} href={`/community/${m.id}`}>
                    <article className="flex gap-4 border border-white/10 rounded-lg p-4 bg-black/40 hover:bg-black/60 transition-colors cursor-pointer">
                      <Artwork src={m.artworkUrl} alt="" className="w-20 h-20 rounded shrink-0" />
                      <div className="min-w-0">
                        <h3 className="font-semibold leading-snug truncate">{m.title}</h3>
                        <div className="text-white/60 text-sm truncate">{m.name || m.handle}</div>
                        {m.genre && (
                          <Badge variant="outline" className="mt-2 text-xs border-white/20 text-white/70">
                            {m.genre}
                          </Badge>
                        )}
                      </div>
                    </article>
                  </Link>
                ))}
              </div>
            )}
            <div className="mt-4">
              <Link href="/mixes">
                <span className="text-sm text-white/70 hover:text-white underline cursor-pointer">All mixes</span>
              </Link>
            </div>
          </TabsContent>

          {/* Archive: every published episode, searchable */}
          <TabsContent value="archive" className="mt-8">
            <h2 className="text-xl font-bold text-white mb-1">ARCHIVE</h2>
            <p className="text-white/60 text-sm mb-6">
              {published.length} published {published.length === 1 ? "episode" : "episodes"}.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 mb-6">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
                <Input
                  value={search}
                  onChange={e => {
                    setSearch(e.target.value);
                    setShown(24);
                  }}
                  placeholder="Search by title, host or series"
                  className="pl-9 bg-white/5 border-white/10 text-white"
                  aria-label="Search the archive"
                />
              </div>
              {genres.length > 0 && (
                <select
                  value={genre ?? ""}
                  onChange={e => {
                    setGenre(e.target.value || null);
                    setShown(24);
                  }}
                  className="bg-white/5 border border-white/10 rounded-md px-3 py-2 text-sm text-white"
                  aria-label="Filter by genre"
                >
                  <option value="">All genres</option>
                  {genres.map(g => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {archive.length === 0 ? (
              <Empty>{published.length === 0 ? "No episodes have been published yet." : "No episodes match that search."}</Empty>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                  {archive.slice(0, shown).map(ep => (
                    <EpisodeCard key={ep.id} ep={ep} />
                  ))}
                </div>
                {archive.length > shown && (
                  <div className="text-center mt-8">
                    <Button variant="outline" className="border-white/20 text-white" onClick={() => setShown(n => n + 24)}>
                      Show more
                    </Button>
                  </div>
                )}
              </>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
