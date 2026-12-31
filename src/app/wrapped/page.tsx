"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Download, Sparkles } from "lucide-react";
import { useGameVault } from "@/components/providers/gamevault-provider";
import { Button, Card, CoverArt, PageHeader, Skeleton } from "@/components/ui/primitives";
import { TiltCard } from "@/components/ui/spatial";
import { formatMinutes } from "@/lib/utils";

function computeLongestStreakDays(dates: string[]): number {
  const unique = Array.from(new Set(dates)).sort();
  if (unique.length === 0) return 0;
  let longest = 1;
  let current = 1;
  for (let i = 1; i < unique.length; i++) {
    const prevStr = unique[i - 1];
    const currStr = unique[i];
    if (!prevStr || !currStr) continue;
    const prev = new Date(`${prevStr}T00:00:00Z`).getTime();
    const curr = new Date(`${currStr}T00:00:00Z`).getTime();
    const diffDays = Math.round((curr - prev) / 86_400_000);
    if (diffDays === 1) {
      current += 1;
      if (current > longest) longest = current;
    } else if (diffDays > 1) {
      current = 1;
    }
  }
  return longest;
}

export default function WrappedPage() {
  const { data, loading, toast } = useGameVault();
  const [step, setStep] = React.useState(0);
  const [periodMode, setPeriodMode] = React.useState<"year" | "month">("year");

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/2" />
        <Skeleton className="h-[440px] max-w-md mx-auto" />
      </div>
    );
  }

  const w = data.wrapped;
  const activeDates = [
    ...data.playSessions.filter((s) => s.durationSeconds > 0).map((s) => s.startedAt.slice(0, 10)),
    ...data.playtimeSnapshots.filter((s) => s.deltaMinutes > 0).map((s) => s.snapshotDate),
  ];
  const longestStreak = computeLongestStreakDays(activeDates);

  const now = new Date();
  const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const currentMonthLabel = now.toLocaleString("en-US", { month: "long", year: "numeric" });
  const monthSessions = data.playSessions.filter((s) => s.startedAt.startsWith(currentMonthPrefix));
  const monthMinutes = monthSessions.reduce((sum, s) => sum + Math.round(s.durationSeconds / 60), 0);
  const monthTrophies = data.userAchievements.filter((ua) => ua.unlocked && ua.unlockedAt?.startsWith(currentMonthPrefix));

  const slides = periodMode === "month" ? [
    {
      eyebrow: `${currentMonthLabel.toUpperCase()} WRAPPED`,
      bg: "from-[#1D3557] to-[#0F1E33]",
      title: `${(monthMinutes / 60).toFixed(1)} hours tracked`,
      subtitle: `${monthSessions.length} tracked session${monthSessions.length === 1 ? "" : "s"} logged in ${currentMonthLabel}. Reflects verified session timestamps only.`,
      accent: "#93C5FD",
    },
    {
      eyebrow: "MONTHLY UNLOCKS",
      bg: "from-[#1F2433] to-[#11131C]",
      title: `${monthTrophies.length} unlocked`,
      subtitle: "Verified platform unlock timestamps recorded this month across PlayStation and Xbox.",
      accent: "#C4B5FD",
    },
    {
      eyebrow: "VERIFIED STREAK",
      bg: "from-[#1E2E2B] to-[#0D1614]",
      title: longestStreak > 0 ? `${longestStreak}-day streak` : "No streak yet",
      subtitle: longestStreak > 0
        ? "Longest consecutive run of days with recorded sessions or snapshot deltas."
        : "Track daily sessions to build your verified gaming streak.",
      accent: "#99F6E4",
    },
  ] : [
    {
      eyebrow: `${w.year} GAMING WRAPPED`,
      bg: "from-[#1D3557] to-[#0F1E33]",
      title: `${w.totalHours} hours played`,
      subtitle: `Across ${w.totalGamesPlayed} titles on PlayStation & Xbox. ${w.gamesCompleted} completed from start to credits.`,
      accent: "#93C5FD",
    },
    {
      eyebrow: "MOST PLAYED GAME",
      bg: "from-[#3B2F16] to-[#17120A]",
      title: w.mostPlayedGame?.title ?? "No games yet",
      subtitle: w.mostPlayedGame
        ? `${w.mostPlayedGame.hours} hours logged · ${w.mostPlayedGame.developer ?? "Favorite world"}`
        : "Start tracking to reveal your top title.",
      accent: "#F5D076",
      coverUrl: w.mostPlayedGame?.coverUrl ?? null,
    },
    {
      eyebrow: "HOME PLATFORM",
      bg:
        w.mostPlayedPlatform.name.includes("PlayStation")
          ? "from-[#003791] to-[#0B1B3B]"
          : "from-[#0C5A2F] to-[#082415]",
      title: w.mostPlayedPlatform.name,
      subtitle: `${Math.round(w.mostPlayedPlatform.minutes / 60)} hours — your primary console this year.`,
      accent: "#86EFAC",
    },
    {
      eyebrow: "TROPHIES & GAMERSCORE",
      bg: "from-[#1F2433] to-[#11131C]",
      title: `${w.psTrophiesTotal} Trophies · ${w.xboxGamerscore.toLocaleString()}G`,
      subtitle: `${w.psPlatinums} PlayStation Platinum${w.psPlatinums === 1 ? "" : "s"} unlocked. Scoring systems kept distinct.`,
      accent: "#C4B5FD",
    },
    {
      eyebrow: "PEAK ACTIVITY & GENRES",
      bg: "from-[#4A2024] to-[#1C0C0F]",
      title: w.mostActiveMonth.month,
      subtitle: `${w.mostActiveMonth.hours} hours logged in your biggest month. Top genres: ${w.favoriteGenres.map((g) => g.genre).join(", ")}.`,
      accent: "#FCA5A5",
    },
    {
      eyebrow: "LONGEST SESSION",
      bg: "from-[#1E2E2B] to-[#0D1614]",
      title: w.longestSession
        ? formatMinutes(w.longestSession.minutes)
        : "No sessions yet",
      subtitle: w.longestSession
        ? `${w.longestSession.gameTitle}${w.longestSession.notes ? ` — "${w.longestSession.notes}"` : ""}`
        : "Use the live session timer to capture your marathons.",
      accent: "#99F6E4",
    },
  ];

  const current = slides[Math.min(step, slides.length - 1)] ?? slides[0]!;

  const exportCardPng = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
    grad.addColorStop(0, "#1D3557");
    grad.addColorStop(1, "#0E1621");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1350);

    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 3;
    ctx.strokeRect(48, 48, 984, 1254);

    ctx.fillStyle = "#93C5FD";
    ctx.font = "bold 28px system-ui, sans-serif";
    ctx.fillText(`GAMEVAULT · ${w.year} WRAPPED`, 96, 150);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 64px system-ui, sans-serif";
    ctx.fillText(w.playerName, 96, 250);

    const rows: Array<[string, string]> = [
      ["TOTAL PLAYTIME", `${w.totalHours} hrs`],
      ["GAMES COMPLETED", `${w.gamesCompleted} / ${w.totalGamesPlayed}`],
      ["MOST PLAYED", w.mostPlayedGame?.title ?? "—"],
      ["HOME PLATFORM", w.mostPlayedPlatform.name],
      ["PS TROPHIES", `${w.psTrophiesTotal} (${w.psPlatinums} Platinum)`],
      ["XBOX GAMERSCORE", `${w.xboxGamerscore.toLocaleString()}G`],
      ["PEAK MONTH", `${w.mostActiveMonth.month} (${w.mostActiveMonth.hours}h)`],
    ];

    let y = 410;
    for (const [label, value] of rows) {
      ctx.fillStyle = "rgba(255,255,255,0.58)";
      ctx.font = "600 22px system-ui, sans-serif";
      ctx.fillText(label, 96, y);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 44px system-ui, sans-serif";
      ctx.fillText(value, 96, y + 54);
      y += 126;
    }

    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.font = "600 22px system-ui, sans-serif";
    if (w.hasEstimatedData) {
      ctx.fillStyle = "rgba(255,210,120,0.85)";
      ctx.font = "500 20px system-ui, sans-serif";
      ctx.fillText("Includes manual/imported or incomplete platform playtime.", 96, 1208);
    }
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.font = "600 22px system-ui, sans-serif";
    ctx.fillText("Track. Play. Complete. Compete.", 96, 1245);

    const link = document.createElement("a");
    link.download = `gamevault-wrapped-${w.year}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    toast(`Exported gamevault-wrapped-${w.year}.png`, "success");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Annual Recap"
        title={`${w.year} Gaming Wrapped`}
        description="Your year in review across PlayStation and Xbox. Download a clean summary card as a shareable PNG."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="gv-segmented" role="group" aria-label="Wrapped period">
              <button
                type="button"
                className={periodMode === "year" ? "active" : ""}
                onClick={() => { setPeriodMode("year"); setStep(0); }}
              >
                Yearly
              </button>
              <button
                type="button"
                className={periodMode === "month" ? "active" : ""}
                onClick={() => { setPeriodMode("month"); setStep(0); }}
              >
                Monthly
              </button>
            </div>
            <Button onClick={exportCardPng}>
              <Download className="h-4 w-4" />
              Export PNG card
            </Button>
          </div>
        }
      />

      {/* Animated Story Card Deck */}
      <div className="max-w-lg mx-auto space-y-4">
        {/* Progress bar */}
        <div className="flex gap-1.5">
          {slides.map((_, idx) => (
            <button
              key={idx}
              onClick={() => setStep(idx)}
              aria-label={`Go to slide ${idx + 1}`}
              className="h-1.5 flex-1 rounded-full bg-[var(--border)] overflow-hidden cursor-pointer"
            >
              <div
                className="h-full rounded-full bg-[var(--text)] transition-all duration-300"
                style={{ width: idx <= step ? "100%" : "0%" }}
              />
            </button>
          ))}
        </div>

        <TiltCard maxTilt={5.5} className="rounded-3xl"><div className="relative h-[460px]">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 24, scale: 0.98 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -24, scale: 0.98 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className={`h-full rounded-3xl bg-gradient-to-br ${current.bg} p-8 text-white shadow-2xl flex flex-col justify-between border border-white/10`}
            >
              <div className="flex items-center justify-between">
                <span
                  className="text-[11px] font-bold uppercase tracking-[0.18em]"
                  style={{ color: current.accent }}
                >
                  {current.eyebrow}
                </span>
                <Sparkles className="h-4 w-4 opacity-70" />
              </div>

              <div className="space-y-5 my-auto">
                {"coverUrl" in current && current.coverUrl && (
                  <div className="w-36 shadow-2xl">
                    <CoverArt src={current.coverUrl} title={current.title} />
                  </div>
                )}
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">
                  {current.title}
                </h2>
                <p className="text-sm text-white/80 leading-relaxed max-w-sm">
                  {current.subtitle}
                </p>
              </div>

              <div className="flex items-center justify-between text-[11px] text-white/55 font-medium">
                <span>{w.playerName}</span>
                <span>
                  {step + 1} / {slides.length}
                </span>
              </div>
            </motion.div>
          </AnimatePresence>
        </div></TiltCard>

        <div className="flex items-center justify-between">
          <Button
            variant="secondary"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </Button>
          <Button
            variant="primary"
            disabled={step === slides.length - 1}
            onClick={() => setStep((s) => Math.min(slides.length - 1, s + 1))}
          >
            Next card
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        {w.hasEstimatedData && (
          <Card className="p-3.5 text-xs text-[var(--text-secondary)]">
            Note: Includes manually recorded or imported playtime. Connect PlayStation or Xbox accounts in Settings to include platform-verified playtime.
          </Card>
        )}
      </div>
    </div>
  );
}
