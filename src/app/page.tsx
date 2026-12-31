"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  BarChart3,
  CheckCircle2,
  Clock3,
  Gamepad2,
  Library,
  Play,
  Plus,
  Sparkles,
  Timer,
  Trophy,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useGameVault } from "@/components/providers/gamevault-provider";
import {
  Button,
  Card,
  CoverArt,
  PlatformBadge,
  Skeleton,
  StatusBadge,
  TrophyTierBadge,
} from "@/components/ui/primitives";
import { Reveal, RingProgress, TiltCard } from "@/components/ui/spatial";
import {
  cn,
  formatHours,
  formatMinutes,
  formatRelativeDate,
  formatTimer,
} from "@/lib/utils";

function useGreeting(): string {
  const [greeting, setGreeting] = React.useState("");

  React.useEffect(() => {
    function compute() {
      const hour = new Date().getHours();
      if (hour >= 5 && hour < 12) return "Good morning";
      if (hour >= 12 && hour < 17) return "Good afternoon";
      return "Good evening";
    }
    setGreeting(compute());
    // Recompute at the next period boundary
    const now = new Date();
    const hour = now.getHours();
    const nextBoundary = hour < 5 ? 5 : hour < 12 ? 12 : hour < 17 ? 17 : 29; // 29 = 5 next day
    const nextDate = new Date(now);
    nextDate.setHours(nextBoundary % 24, 0, 0, 0);
    if (nextBoundary >= 24) nextDate.setDate(nextDate.getDate() + 1);
    const msUntilNext = nextDate.getTime() - now.getTime();
    const timer = setTimeout(() => setGreeting(compute()), msUntilNext);
    return () => clearTimeout(timer);
  }, []);

  return greeting;
}

export default function DashboardPage() {
  const { data, loading, activeSession, elapsedSeconds, startSession, error, errorStatus, refresh } = useGameVault();
  const router = useRouter();
  const greeting = useGreeting();
  const [activityWindow, setActivityWindow] = React.useState<"weekly" | "monthly">("weekly");

  // In Supabase mode an unauthenticated workspace fetch returns 401.
  // Redirect to login only on 401 so a transient 500 never causes a redirect loop.
  React.useEffect(() => {
    if (!loading && !data && errorStatus === 401) {
      router.replace("/auth/login");
    }
  }, [loading, data, errorStatus, router]);

  if (!loading && !data && error && errorStatus !== 401) {
    return (
      <Card className="mx-auto max-w-md p-6 text-center space-y-3">
        <h1 className="text-lg font-bold">Could not load your dashboard</h1>
        <p className="text-xs text-[var(--text-secondary)]">{error}</p>
        <Button onClick={() => void refresh()}>Try again</Button>
      </Card>
    );
  }

  if (loading || !data) {
    return (
      <div className="gv-dashboard space-y-6">
        <Skeleton className="h-[290px] w-full rounded-[28px]" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div>
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5"><Skeleton className="h-[420px] xl:col-span-2" /><Skeleton className="h-[420px]" /></div>
      </div>
    );
  }

  const { summary, profile, connectedAccounts } = data;
  const chartData = activityWindow === "weekly" ? summary.weeklyActivity : summary.monthlyActivity;
  const activeGame = activeSession ? data.games.find((game) => game.id === activeSession.gameId) : null;
  const playingNow = data.unifiedLibrary.find((entry) => entry.primaryStatus === "playing");
  const featured = summary.recentlyPlayed[0] ?? summary.mostPlayed[0] ?? null;
  const psConn = connectedAccounts.find((account) => account.platformSlug === "psn");
  const xboxConn = connectedAccounts.find((account) => account.platformSlug === "xbox");
  const completionRate = Math.round((summary.gamesCompleted / Math.max(1, summary.gamesPlayed)) * 100);
  const sourceTotal = Object.values(summary.sourceTotals).reduce((sum, minutes) => sum + minutes, 0);
  const weekMinutes = summary.weeklyActivity.reduce((sum, day) => sum + day.totalMinutes, 0);
  const weekHours = Math.floor(weekMinutes / 60);
  const weekRemainder = weekMinutes % 60;

  const kpis = [
    { label: "Total playtime", value: formatHours(summary.totalPlaytimeMinutes, 1), detail: `${formatMinutes(summary.totalPlaytimeMinutes)} tracked`, icon: Clock3, tone: "violet" },
    { label: "Games in your vault", value: String(summary.totalLibraryCount), detail: `${summary.gamesPlayed} played`, icon: Gamepad2, tone: "blue" },
    { label: "Games completed", value: String(summary.gamesCompleted), detail: `${completionRate}% completion rate`, icon: CheckCircle2, tone: "green" },
    { label: "Achievements earned", value: (summary.psTrophies.total + summary.xboxStats.unlocked).toLocaleString(), detail: `${summary.psTrophies.platinum} platinum · ${summary.xboxStats.gamerscoreEarned.toLocaleString()}G`, icon: Trophy, tone: "amber" },
  ];

  return (
    <div className="gv-dashboard">
      <Reveal><section className="gv-dashboard-hero" aria-labelledby="dashboard-heading">
        <div
          className="gv-dashboard-hero-art"
          aria-hidden="true"
          style={{
            backgroundImage: (featured?.game.heroUrl || featured?.game.coverUrl)
              ? `url(${featured.game.heroUrl || featured.game.coverUrl})`
              : undefined,
          }}
        />
        <div className="gv-dashboard-hero-content">
          <div className="gv-dashboard-intro">
            <span className="gv-eyebrow">YOUR PERSONAL GAMING UNIVERSE</span>
            <h1 id="dashboard-heading">
              {greeting || "Welcome back"}, {profile.displayName.split(" ")[0]} <span aria-hidden="true">✦</span>
            </h1>
            <p>{summary.totalLibraryCount} games in your vault. Your PlayStation and Xbox journey, all in one place.</p>
            {featured && (
              <Link href={`/library/${featured.game.id}`} className="gv-featured-game-link">
                <span className="gv-featured-kicker">PICK UP WHERE YOU LEFT OFF</span>
                <strong>{featured.game.title}</strong>
                <span>{formatHours(featured.totalPlaytimeMinutes)} played <ArrowUpRight className="h-3.5 w-3.5" /></span>
              </Link>
            )}
            <div className="gv-dashboard-hero-actions">
              <Link href="/library?add=1"><Button variant="secondary"><Plus className="h-4 w-4" /> Add game</Button></Link>
              <Link href="/sessions"><Button variant="primary"><Timer className="h-4 w-4" /> {activeSession ? "View session" : "Start session"}</Button></Link>
            </div>
          </div>
          {featured ? (
            <TiltCard maxTilt={5} className="rounded-[20px]">
              <Link href={`/library/${featured.game.id}`} className="gv-dashboard-featured-visual"
                style={{ backgroundImage: (featured.game.heroUrl || featured.game.coverUrl) ? `url(${featured.game.heroUrl || featured.game.coverUrl})` : "url(/images/vault-monolith.png)" }}
                aria-label={`Open ${featured.game.title}`}>
                <span className="gv-dashboard-featured-platforms">
                  {featured.records.slice(0, 2).map((record) => (
                    <PlatformBadge key={record.id} slug={record.platformSlug} compact overlay />
                  ))}
                </span>
                <span className="gv-dashboard-featured-title">{featured.game.title}</span>
                <span className="gv-dashboard-featured-play"><Play className="h-4 w-4 fill-current" /></span>
              </Link>
            </TiltCard>
          ) : (
            <TiltCard maxTilt={4} className="rounded-[20px]">
              <div
                className="gv-dashboard-featured-visual"
                style={{ backgroundImage: "url(/images/vault-monolith.png)" }}
                aria-hidden="true"
              >
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#7dd3fc]">
                  Obsidian Studio
                </span>
                <span className="gv-dashboard-featured-title">Your next world awaits</span>
              </div>
            </TiltCard>
          )}
        </div>
      </section></Reveal>

      <Reveal delay={0.05}><section className="gv-dashboard-kpis grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} className={`gv-kpi gv-kpi-${kpi.tone} gv-surface-sheen p-4 sm:p-5`}>
              <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-[var(--text-secondary)]">{kpi.label}</span>{kpi.label === "Games completed" ? <RingProgress value={completionRate} size={36} stroke={3.5} color="var(--success)" label={`${completionRate}%`} /> : <span className="gv-kpi-icon"><Icon className="h-[18px] w-[18px]" /></span>}</div>
              <div className="mt-4"><p className="text-[27px] sm:text-[30px] font-extrabold tracking-[-.06em] leading-none tabular-nums">{kpi.value}</p><p className="mt-2 text-[11px] font-medium text-[var(--text-muted)] truncate">{kpi.detail}</p></div>
            </Card>
          );
        })}
      </section></Reveal>

      <Reveal delay={0.1}><section className="gv-dashboard-feature-rows space-y-5">
        {/* Row 1: Continue Playing + Now Playing (shared top & bottom datum) */}
        <div className="gv-dashboard-feature-row grid grid-cols-1 xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,0.9fr)] gap-5 items-stretch">
          <div className="flex flex-col min-w-0 gap-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <span className="gv-section-kicker">YOUR NEXT ADVENTURE</span>
                <h2>Continue playing</h2>
              </div>
              <Link href="/library" className="gv-text-link">View library <ArrowUpRight className="h-3.5 w-3.5" /></Link>
            </div>
            <div className="gv-mobile-game-rail grid flex-1 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 items-stretch" aria-label="Recently played games">
              {summary.recentlyPlayed.slice(0, 3).map((entry) => (
                <TiltCard key={entry.game.id} maxTilt={4.5} className="rounded-[18px] h-full">
                <Link href={`/library/${entry.game.id}`} className="gv-feature-game group flex h-full flex-col">
                  <div className="gv-feature-game-art">
                    <CoverArt src={entry.game.heroUrl || entry.game.coverUrl} title={entry.game.title} className="rounded-none border-0" />
                    <div className="gv-feature-game-shade" />
                    <div className="absolute left-3 top-3 flex gap-1">{entry.records.map((record) => <PlatformBadge key={record.id} slug={record.platformSlug} compact overlay />)}</div>
                    <span className="gv-feature-play"><Play className="h-4 w-4 fill-current" /></span>
                    <div className="gv-feature-game-copy">
                      <strong>{entry.game.title}</strong>
                      <span>{formatHours(entry.totalPlaytimeMinutes)} played</span>
                    </div>
                  </div>
                  <div className="gv-feature-game-meta mt-auto">
                    <span className="truncate">{entry.game.genres.slice(0, 2).join(" · ") || "In your library"}</span>
                    <span className="shrink-0">{formatRelativeDate(entry.lastPlayedAt)}</span>
                  </div>
                </Link>
                </TiltCard>
              ))}
              {summary.recentlyPlayed.length === 0 && (
                <Card className="col-span-full flex h-full flex-col items-center justify-center py-12 text-center">
                  <Gamepad2 className="mx-auto h-7 w-7 text-[var(--text-muted)]" />
                  <p className="mt-3 text-sm font-semibold">Your next adventure starts here</p>
                  <Link href="/library?add=1" className="gv-text-link justify-center mt-2">Add your first game <ArrowRight className="h-3.5 w-3.5" /></Link>
                </Card>
              )}
            </div>
          </div>

          <div className="flex flex-col min-w-0 gap-4">
            <div className="hidden xl:flex items-end justify-between gap-3 gv-row-header-spacer" aria-hidden="true">
              <div>
                <span className="gv-section-kicker">SESSION</span>
                <h2>Now playing</h2>
              </div>
            </div>
            <Card className="gv-session-card flex h-full flex-1 flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="gv-section-kicker mb-0">NOW PLAYING</span>
                  <span className={cn("gv-live-pill", activeSession ? "is-live" : "")}>
                    {activeSession ? (activeSession.state === "active" ? "Live session" : "Paused") : "Ready when you are"}
                  </span>
                </div>
                {activeSession && activeGame ? (
                  <div className="gv-session-game">
                    <div className="w-[74px] shrink-0"><CoverArt src={activeGame.coverUrl} title={activeGame.title} /></div>
                    <div className="min-w-0">
                      <strong>{activeGame.title}</strong>
                      <PlatformBadge slug={activeSession.platformSlug} compact />
                      <p className="gv-session-timer">{formatTimer(elapsedSeconds)}</p>
                    </div>
                  </div>
                ) : playingNow ? (
                  <div className="gv-session-game">
                    <div className="w-[74px] shrink-0"><CoverArt src={playingNow.game.coverUrl} title={playingNow.game.title} /></div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-[var(--text-muted)]">Up next</span>
                      <strong>{playingNow.game.title}</strong>
                      <p className="text-xs text-[var(--text-secondary)]">{formatHours(playingNow.totalPlaytimeMinutes)} logged</p>
                    </div>
                  </div>
                ) : (
                  <div className="gv-session-empty">
                    <Gamepad2 className="h-7 w-7" />
                    <p>No active game selected</p>
                  </div>
                )}
              </div>
              {activeSession ? (
                <Link href="/sessions" className="mt-4 block"><Button className="w-full">Manage session <ArrowRight className="h-4 w-4" /></Button></Link>
              ) : playingNow ? (
                <Button className="w-full mt-4" onClick={() => startSession({ gameId: playingNow.game.id, userGameId: playingNow.records[0]!.id, platformSlug: playingNow.records[0]!.platformSlug })}>
                  <Play className="h-4 w-4 fill-current" /> Start tracking
                </Button>
              ) : (
                <Link href="/library" className="mt-4 block"><Button className="w-full" variant="secondary">Choose a game</Button></Link>
              )}
            </Card>
          </div>
        </div>

        {/* Row 2: Quick Actions + Gaming Activity + Connected Platforms (equal card heights) */}
        <div className="gv-dashboard-feature-row-secondary grid grid-cols-1 xl:grid-cols-[minmax(0,1.8fr)_minmax(300px,0.9fr)] gap-5 items-stretch">
          <div className="gv-dashboard-action-pair grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch min-w-0">
            <Card className="gv-quick-actions-card flex h-full flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <span className="gv-section-kicker">SHORTCUTS</span>
                  <h3>Quick actions</h3>
                </div>
                <Sparkles className="h-5 w-5 text-[var(--accent)]" />
              </div>
              <div className="grid grid-cols-3 gap-2.5 mt-auto">
                <Link href="/sessions" className="gv-quick-action"><Timer /><span>Track session</span></Link>
                <Link href="/library?add=1" className="gv-quick-action"><Plus /><span>Add game</span></Link>
                <Link href="/analytics" className="gv-quick-action"><BarChart3 /><span>View stats</span></Link>
              </div>
            </Card>
            <Card className="gv-activity-card flex h-full flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div>
                  <span className="gv-section-kicker">YOUR WEEK</span>
                  <h3>Gaming activity</h3>
                </div>
                <span className="gv-week-total">{weekHours}h {weekRemainder}m</span>
              </div>
              <div className="gv-week-bars mt-auto" aria-label="Weekly playtime chart">
                {summary.weeklyActivity.map((day) => {
                  const max = Math.max(1, ...summary.weeklyActivity.map((item) => item.totalMinutes));
                  return (
                    <div key={day.date} className="gv-week-bar-col">
                      <div className="gv-week-bar-track">
                        <div className="gv-week-bar" style={{ height: `${Math.max(5, day.totalMinutes / max * 100)}%` }} title={`${day.label}: ${formatHours(day.totalMinutes)}`} />
                      </div>
                      <span>{day.label.slice(0, 1)}</span>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>

          <Card className="gv-platform-card flex h-full flex-col justify-between min-w-0">
            <div>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <span className="gv-section-kicker">YOUR ACCOUNTS</span>
                  <h3>Connected platforms</h3>
                </div>
                <Link href="/settings" className="gv-text-link">Manage</Link>
              </div>
              {[
                { label: "PlayStation Network", account: psConn, color: "#4d8ef0", detail: psConn?.status === "connected" ? `${psConn.externalUsername} · ${psConn.providerLabel}` : "Connect your PlayStation account" },
                { label: "Xbox Live", account: xboxConn, color: "#2dd47a", detail: xboxConn?.status === "connected" ? `${xboxConn.externalUsername} · ${xboxConn.providerLabel}` : "Connect your Xbox account" },
              ].map((platform) => (
                <div key={platform.label} className="gv-platform-row">
                  <span className="gv-platform-dot" style={{ background: platform.color }} />
                  <div className="min-w-0 flex-1">
                    <strong>{platform.label}</strong>
                    <span>{platform.detail}</span>
                  </div>
                  <span className={cn("gv-platform-status", platform.account?.status === "connected" ? "connected" : "")}>
                    {platform.account?.status === "connected" ? "Connected" : "Offline"}
                  </span>
                </div>
              ))}
            </div>
            <div className="gv-platform-score-grid">
              <div>
                <span>PS trophies</span>
                <strong>{summary.psTrophies.total.toLocaleString()}</strong>
                <small>{summary.psTrophies.platinum} platinum</small>
              </div>
              <div>
                <span>Xbox gamerscore</span>
                <strong>{summary.xboxStats.gamerscoreEarned.toLocaleString()}G</strong>
                <small>{summary.xboxStats.unlocked}/{summary.xboxStats.total} unlocked</small>
              </div>
            </div>
          </Card>
        </div>
      </section></Reveal>

      <section className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-stretch">
        <Card className="xl:col-span-2 gv-chart-card flex h-full flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5"><div><span className="gv-section-kicker">PLAYTIME OVERVIEW</span><h2>Gaming activity</h2><p className="text-xs text-[var(--text-secondary)] mt-1">Hours logged across your connected platforms</p></div><div className="gv-segmented">{(["weekly", "monthly"] as const).map((window) => <button key={window} onClick={() => setActivityWindow(window)} className={activityWindow === window ? "active" : ""}>{window}</button>)}</div></div>
          <div className="h-[260px] w-full flex-1"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData} barGap={4}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "var(--text-muted)", fontSize: 11 }} /><YAxis axisLine={false} tickLine={false} tickFormatter={(value) => `${value}h`} tick={{ fill: "var(--text-muted)", fontSize: 11 }} width={34} /><Tooltip cursor={{ fill: "var(--surface-subtle)", opacity: .7 }} contentStyle={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", borderRadius: 13, fontSize: 12, color: "var(--text)" }} /><Bar dataKey="psHours" name="PlayStation" stackId="a" fill="#0070d1" radius={[0, 0, 4, 4]} /><Bar dataKey="xboxHours" name="Xbox" stackId="a" fill="#2dd47a" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div>
          <div className="gv-source-note mt-auto"><span>{formatHours(sourceTotal)} accounted for across all playtime sources</span><Link href="/analytics">Explore analytics <ArrowUpRight className="h-3.5 w-3.5" /></Link></div>
        </Card>
        <Card className="gv-most-played-card flex h-full flex-col">
          <div className="flex items-center justify-between mb-4"><div><span className="gv-section-kicker">YOUR ROTATION</span><h2>Most played</h2></div><Link href="/library" className="gv-text-link">All games <ArrowUpRight className="h-3.5 w-3.5" /></Link></div>
          <div className="space-y-3">{summary.mostPlayed.slice(0, 4).map((entry, index) => { const max = Math.max(1, summary.mostPlayed[0]?.totalPlaytimeMinutes ?? 1); return <Link key={entry.game.id} href={`/library/${entry.game.id}`} className="gv-most-played-row"><span className="gv-rank">0{index + 1}</span><div className="w-11 shrink-0"><CoverArt src={entry.game.coverUrl} title={entry.game.title} /></div><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><strong>{entry.game.title}</strong><span>{formatHours(entry.totalPlaytimeMinutes)}</span></div><div className="gv-progress-track"><span style={{ width: `${entry.totalPlaytimeMinutes / max * 100}%` }} /></div></div></Link>; })}</div>
        </Card>
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-stretch">
        <Card className="gv-achievements-card flex h-full flex-col"><div className="flex items-center justify-between mb-4"><div><span className="gv-section-kicker">RECENT WINS</span><h2>Achievements & trophies</h2></div><Link href="/achievements" className="gv-text-link">View all <ArrowUpRight className="h-3.5 w-3.5" /></Link></div><div className="space-y-2.5">{summary.recentAchievements.slice(0, 4).map((achievement) => <Link key={achievement.id} href={`/library/${achievement.gameId}`} className="gv-achievement-row"><span className="gv-achievement-icon">{achievement.platformSlug === "psn" ? <Trophy className="h-4 w-4" /> : <Award className="h-4 w-4" />}</span><span className="min-w-0 flex-1"><strong>{achievement.title}</strong><small>{achievement.gameTitle} · {formatRelativeDate(achievement.unlockedAt)}</small></span><span className="shrink-0">{achievement.platformSlug === "psn" && achievement.trophyTier ? <TrophyTierBadge tier={achievement.trophyTier} /> : <b className="gv-gamerscore">{achievement.gamerscore}G</b>}</span></Link>)}{summary.recentAchievements.length === 0 && <p className="py-8 text-center text-sm text-[var(--text-muted)]">Your next achievement is waiting.</p>}</div></Card>
        <Card className="gv-data-card flex h-full flex-col"><div className="flex items-center justify-between mb-4"><div><span className="gv-section-kicker">DATA INTEGRITY</span><h2>Where your playtime comes from</h2></div><Link href="/analytics" className="gv-text-link">Details <ArrowUpRight className="h-3.5 w-3.5" /></Link></div><div className="gv-source-list">{([{ label: "Platform sync", value: summary.sourceTotals.platform_sync, color: "#0070d1" }, { label: "Session tracker", value: summary.sourceTotals.session_tracker, color: "#2dd47a" }, { label: "Manual entries", value: summary.sourceTotals.manual, color: "#e3a53d" }, { label: "Imported", value: summary.sourceTotals.imported, color: "#7c8da8" }] as const).map((source) => <div key={source.label} className="gv-source-row"><span className="gv-source-dot" style={{ background: source.color }} /><span>{source.label}</span><strong>{formatHours(source.value)}</strong></div>)}</div><div className="gv-source-total"><span>Total attributed playtime</span><strong>{formatHours(sourceTotal)}</strong></div><Link href="/wrapped" className="gv-wrapped-link mt-auto"><Sparkles className="h-4 w-4" /><span><strong>Your gaming story, in one place</strong><small>Explore your yearly Gaming Wrapped</small></span><ArrowUpRight className="h-4 w-4 ml-auto" /></Link></Card>
      </section>
    </div>
  );
}
