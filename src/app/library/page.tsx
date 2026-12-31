"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Grid3X3,
  Library as LibraryIcon,
  List,
  Plus,
  Search,
  Star,
} from "lucide-react";
import { useGameVault } from "@/components/providers/gamevault-provider";
import {
  Button,
  Card,
  CoverArt,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  PlatformBadge,
  Select,
  Skeleton,
  SourceBadge,
  StatusBadge,
  Textarea,
} from "@/components/ui/primitives";
import { TiltCard } from "@/components/ui/spatial";
import { formatHours, formatRelativeDate } from "@/lib/utils";
import type { Game, GameStatus, PlatformSlug } from "@/types/gamevault";

type SortKey = "recent" | "playtime" | "title" | "rating";

function LibraryPageInner() {
  const { data, loading, refresh, toast } = useGameVault();
  const searchParams = useSearchParams();
  const [query, setQuery] = React.useState("");
  const [platformFilter, setPlatformFilter] = React.useState<string>("all");
  const [genreFilter, setGenreFilter] = React.useState<string>("all");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [sortBy, setSortBy] = React.useState<SortKey>("recent");
  const [viewMode, setViewMode] = React.useState<"grid" | "list">("grid");
  const [addOpen, setAddOpen] = React.useState(false);

  // Add game modal state (IGDB Search + Manual Entry)
  const [igdbQuery, setIgdbQuery] = React.useState("");
  const [igdbResults, setIgdbResults] = React.useState<Game[]>([]);
  const [igdbSource, setIgdbSource] = React.useState<string>("");
  const [searchingIgdb, setSearchingIgdb] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [developer, setDeveloper] = React.useState("");
  const [genresText, setGenresText] = React.useState("Action RPG");
  const [coverUrl, setCoverUrl] = React.useState("");
  const [summaryText, setSummaryText] = React.useState("");
  const [platformSlug, setPlatformSlug] = React.useState<PlatformSlug>("ps5");
  const [status, setStatus] = React.useState<GameStatus>("backlog");
  const [manualHours, setManualHours] = React.useState("0");
  const [selectedIgdbId, setSelectedIgdbId] = React.useState<number | null>(null);
  const [metadataSource, setMetadataSource] = React.useState<"igdb" | "manual">("manual");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (searchParams.get("add") === "1") setAddOpen(true);
  }, [searchParams]);

  React.useEffect(() => {
    if (!addOpen) return;
    const handle = setTimeout(async () => {
      setSearchingIgdb(true);
      try {
        const res = await fetch(
          `/api/igdb/search?q=${encodeURIComponent(igdbQuery.trim())}`
        );
        const json = (await res.json()) as { games: Game[]; source: string };
        setIgdbResults(json.games ?? []);
        setIgdbSource(json.source ?? "catalog_fallback");
      } catch {
        setIgdbResults([]);
      } finally {
        setSearchingIgdb(false);
      }
    }, 260);
    return () => clearTimeout(handle);
  }, [addOpen, igdbQuery]);

  const genres = React.useMemo(() => {
    const s = new Set<string>();
    data?.unifiedLibrary.forEach((e) => e.game.genres.forEach((g) => s.add(g)));
    return Array.from(s).sort();
  }, [data]);

  const filtered = React.useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.unifiedLibrary
      .filter((e) => {
        if (
          q &&
          !e.game.title.toLowerCase().includes(q) &&
          !(e.game.developer ?? "").toLowerCase().includes(q)
        ) {
          return false;
        }
        if (
          platformFilter !== "all" &&
          !e.records.some((r) => r.platformSlug === platformFilter)
        ) {
          return false;
        }
        if (genreFilter !== "all" && !e.game.genres.includes(genreFilter)) {
          return false;
        }
        if (
          statusFilter !== "all" &&
          !e.records.some((r) => r.status === statusFilter)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "playtime") return b.totalPlaytimeMinutes - a.totalPlaytimeMinutes;
        if (sortBy === "title") return a.game.title.localeCompare(b.game.title);
        if (sortBy === "rating") {
          const ra = a.review?.rating ?? a.records[0]?.personalRating ?? 0;
          const rb = b.review?.rating ?? b.records[0]?.personalRating ?? 0;
          return rb - ra;
        }
        return (b.lastPlayedAt ?? "").localeCompare(a.lastPlayedAt ?? "");
      });
  }, [data, query, platformFilter, genreFilter, statusFilter, sortBy]);

  const pickCatalogGame = (g: Game) => {
    setTitle(g.title);
    setDeveloper(g.developer ?? "");
    setGenresText(g.genres.join(", "));
    setCoverUrl(g.coverUrl ?? "");
    setSummaryText(g.summary ?? "");
    setSelectedIgdbId(g.igdbId ?? null);
    setMetadataSource(g.metadataSource === "igdb" ? "igdb" : "manual");
    if (g.platformSlugs[0]) setPlatformSlug(g.platformSlugs[0]);
  };

  const handleAddGame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          developer: developer.trim() || null,
          genres: genresText
            .split(",")
            .map((g) => g.trim())
            .filter(Boolean),
          coverUrl: coverUrl.trim() || null,
          summary: summaryText.trim() || null,
          platformSlug,
          status,
          manualPlaytimeMinutes: Math.max(0, Math.round(Number(manualHours || 0) * 60)),
          igdbId: selectedIgdbId,
          metadataSource,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast(json.error ?? "Failed to add game.", "error");
        return;
      }
      toast(`Added "${title.trim()}" to your vault.`, "success");
      setAddOpen(false);
      setTitle("");
      setDeveloper("");
      setCoverUrl("");
      setSummaryText("");
      setManualHours("0");
      setSelectedIgdbId(null);
      setMetadataSource("manual");
      await refresh();
    } finally {
      setSubmitting(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="gv-library-page space-y-6">
        <Skeleton className="h-14 w-1/2" />
        <Skeleton className="h-14 w-full" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <Skeleton key={i} className="aspect-[3/4]" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="gv-library-page space-y-6">
      <PageHeader
        eyebrow="Unified Collection"
        title="My Library"
        description={`${data.unifiedLibrary.length} master games across ${data.userGames.length} platform records. Multi-platform titles stay unified without duplication.`}
        actions={
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" />
            Add game
          </Button>
        }
      />

      {/* Search & Filters */}
      <Card className="p-4">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search games or developers..."
              className="pl-10"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              aria-label="Filter by platform"
            >
              <option value="all">All platforms</option>
              <option value="ps5">PlayStation 5</option>
              <option value="ps4">PlayStation 4</option>
              <option value="xbox-series-x">Xbox Series X|S</option>
              <option value="xbox-one">Xbox One</option>
              <option value="pc">PC</option>
              <option value="switch">Switch</option>
            </Select>
            <Select
              value={genreFilter}
              onChange={(e) => setGenreFilter(e.target.value)}
              aria-label="Filter by genre"
            >
              <option value="all">All genres</option>
              {genres.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </Select>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">All statuses</option>
              <option value="playing">Playing</option>
              <option value="completed">Completed</option>
              <option value="backlog">Backlog</option>
              <option value="wishlist">Wishlist</option>
              <option value="paused">Paused</option>
              <option value="dropped">Dropped</option>
            </Select>
            <Select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort games"
            >
              <option value="recent">Recently played</option>
              <option value="playtime">Most played</option>
              <option value="title">Alphabetical</option>
              <option value="rating">Highest rated</option>
            </Select>
            <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
              <button
                onClick={() => setViewMode("grid")}
                aria-label="Grid view"
                className={`rounded-lg p-1.5 cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-[var(--surface)] text-[var(--text)] shadow-2xs"
                    : "text-[var(--text-muted)]"
                }`}
              >
                <Grid3X3 className="h-4 w-4" />
              </button>
              <button
                onClick={() => setViewMode("list")}
                aria-label="List view"
                className={`rounded-lg p-1.5 cursor-pointer ${
                  viewMode === "list"
                    ? "bg-[var(--surface)] text-[var(--text)] shadow-2xs"
                    : "text-[var(--text-muted)]"
                }`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<LibraryIcon className="h-5 w-5" />}
          title="No matching games"
          description="Try clearing your search filters or add a new game to your vault."
          action={<Button onClick={() => setAddOpen(true)}>Add game</Button>}
        />
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-5">
          {filtered.map((entry) => {
            const rating = entry.review?.rating ?? entry.records[0]?.personalRating;
            return (
              <TiltCard key={entry.game.id} maxTilt={5} className="rounded-[1.125rem] h-full">
              <Link
                href={`/library/${entry.game.id}`}
                className="group gv-card gv-card-hover gv-surface-sheen overflow-hidden flex flex-col h-full"
              >
                <div className="relative">
                  <CoverArt
                    src={entry.game.coverUrl}
                    title={entry.game.title}
                    className="rounded-none rounded-t-2xl border-0"
                  />
                  <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1">
                    {entry.records.map((r) => (
                      <PlatformBadge key={r.id} slug={r.platformSlug} compact overlay />
                    ))}
                  </div>
                  {rating !== null && rating !== undefined && (
                    <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur-sm">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      {rating.toFixed(1)}
                    </span>
                  )}
                </div>
                <div className="p-3.5 flex flex-col gap-2 flex-1">
                  <div>
                    <h3 className="text-sm font-bold leading-snug text-[var(--text)] line-clamp-1">
                      {entry.game.title}
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)] line-clamp-1">
                      {entry.game.developer ?? entry.game.genres[0]}
                    </p>
                  </div>
                  <div className="mt-auto flex items-center justify-between gap-2">
                    <StatusBadge status={entry.primaryStatus} />
                    <span className="font-mono text-xs font-bold tabular-nums">
                      {entry.totalPlaytimeMinutes === 0 && entry.records.every((record) => record.isPlaytimeIncomplete) ? "Unavailable" : formatHours(entry.totalPlaytimeMinutes)}
                    </span>
                  </div>
                </div>
              </Link>
              </TiltCard>
            );
          })}
        </div>
      ) : (
        <Card className="p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border)] bg-[var(--surface-subtle)]/60 text-xs font-semibold text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Platforms</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3 text-right">Playtime</th>
                  <th className="px-4 py-3 text-right">Last played</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filtered.map((entry) => (
                  <tr
                    key={entry.game.id}
                    className="hover:bg-[var(--surface-subtle)]/50 transition"
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/library/${entry.game.id}`}
                        className="flex items-center gap-3 font-semibold hover:underline"
                      >
                        <div className="w-9 shrink-0">
                          <CoverArt src={entry.game.coverUrl} title={entry.game.title} />
                        </div>
                        <div>
                          <p className="text-[var(--text)]">{entry.game.title}</p>
                          <p className="text-xs font-normal text-[var(--text-muted)]">
                            {entry.game.genres.slice(0, 2).join(" · ")}
                          </p>
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {entry.records.map((r) => (
                          <PlatformBadge key={r.id} slug={r.platformSlug} compact />
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={entry.primaryStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <SourceBadge source={entry.records[0]!.primarySource} />
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      {entry.totalPlaytimeMinutes === 0 && entry.records.every((record) => record.isPlaytimeIncomplete) ? "Unavailable" : formatHours(entry.totalPlaytimeMinutes)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-[var(--text-secondary)]">
                      {formatRelativeDate(entry.lastPlayedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add Game Modal (IGDB Search + Manual Entry) */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Game to Vault"
        description={
          igdbSource === "igdb_live"
            ? "Connected to live IGDB metadata via Twitch OAuth."
            : "Search curated catalog below or enter manually. Add TWITCH_CLIENT_ID & TWITCH_CLIENT_SECRET in .env.local for live IGDB search."
        }
        maxWidth="max-w-2xl"
      >
        <div className="space-y-5">
          {/* Search catalog */}
          <div className="space-y-2.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Search Metadata Provider ({igdbSource === "igdb_live" ? "IGDB Live" : "Local Catalog"})
            </label>
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
              <Input
                value={igdbQuery}
                onChange={(e) => setIgdbQuery(e.target.value)}
                placeholder="Search e.g. Ghost of Yōtei, Silksong, DOOM..."
                className="pl-10"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
              {searchingIgdb ? (
                <p className="text-xs text-[var(--text-muted)] py-2">Searching...</p>
              ) : (
                igdbResults.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => pickCatalogGame(g)}
                    className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/50 p-2 text-left hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] transition cursor-pointer"
                  >
                    <div className="w-10 shrink-0">
                      <CoverArt src={g.coverUrl} title={g.title} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{g.title}</p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {g.developer ?? g.genres[0]}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleAddGame} className="space-y-4 border-t border-[var(--border)] pt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold mb-1.5">Title *</label>
                <Input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Game title"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Developer</label>
                <Input
                  value={developer}
                  onChange={(e) => setDeveloper(e.target.value)}
                  placeholder="Studio name"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Platform</label>
                <Select
                  className="w-full"
                  value={platformSlug}
                  onChange={(e) => setPlatformSlug(e.target.value as PlatformSlug)}
                >
                  <option value="ps5">PlayStation 5</option>
                  <option value="ps4">PlayStation 4</option>
                  <option value="xbox-series-x">Xbox Series X|S</option>
                  <option value="xbox-one">Xbox One</option>
                  <option value="pc">PC</option>
                  <option value="switch">Nintendo Switch</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Status</label>
                <Select
                  className="w-full"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as GameStatus)}
                >
                  <option value="playing">Currently Playing</option>
                  <option value="backlog">Backlog</option>
                  <option value="wishlist">Wishlist</option>
                  <option value="completed">Completed</option>
                  <option value="paused">Paused</option>
                  <option value="dropped">Dropped</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Genres (comma-separated)
                </label>
                <Input
                  value={genresText}
                  onChange={(e) => setGenresText(e.target.value)}
                  placeholder="RPG, Action"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  Manual Playtime (hours)
                </label>
                <Input
                  type="number"
                  min="0"
                  step="0.5"
                  value={manualHours}
                  onChange={(e) => setManualHours(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">
                Summary (optional)
              </label>
              <Textarea
                rows={2}
                value={summaryText}
                onChange={(e) => setSummaryText(e.target.value)}
                placeholder="Brief game description..."
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Adding..." : "Save to Library"}
              </Button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
}

export default function LibraryPage() {
  return (
    <React.Suspense
      fallback={
        <div className="gv-library-page space-y-6">
          <Skeleton className="h-14 w-1/2" />
          <Skeleton className="h-14 w-full" />
        </div>
      }
    >
      <LibraryPageInner />
    </React.Suspense>
  );
}
