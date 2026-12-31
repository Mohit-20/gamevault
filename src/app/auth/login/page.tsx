"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Gamepad2, ShieldCheck, Sparkles, Trophy } from "lucide-react";
import { Button, Input } from "@/components/ui/primitives";
import { Reveal } from "@/components/ui/spatial";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSafeNextPath } from "@/lib/utils";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const hasSupabase = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!hasSupabase) {
      setError("Authentication is not configured. Please contact the administrator.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error: authError } = await supabase.auth.signInWithPassword({ email, password });

      if (authError) {
        setError(authError.message);
        return;
      }

      router.replace(getSafeNextPath(searchParams.get("next")));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Reveal className="w-full max-w-[420px]">
      <div className="gv-card gv-surface-sheen p-8 sm:p-9 space-y-6 rounded-3xl">
        <div className="space-y-3">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--text)] text-[var(--bg)] shadow-lg">
            <Gamepad2 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--accent)]">
              GameVault Studio
            </p>
            <h1 className="mt-1 text-2xl sm:text-[26px] font-extrabold tracking-[-0.04em] text-[var(--text)]">
              Welcome back
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Sign in to access your unified PlayStation &amp; Xbox vault.
            </p>
          </div>
        </div>

        {!hasSupabase && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            Supabase authentication is not configured.
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Email
            </label>
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              disabled={loading}
              className="h-11 rounded-xl"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              Password
            </label>
            <Input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading}
              className="h-11 rounded-xl"
            />
          </div>

          {error && (
            <div
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400"
              role="alert"
            >
              {error}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full rounded-xl"
            disabled={loading || !hasSupabase}
            loading={loading}
          >
            {loading ? "Signing in..." : "Sign in"}
            {!loading && <ArrowRight className="h-4 w-4" />}
          </Button>
        </form>

        <p className="text-center text-xs text-[var(--text-secondary)]">
          New to GameVault?{" "}
          <Link
            href="/auth/signup"
            className="font-semibold text-[var(--accent)] hover:underline underline-offset-4"
          >
            Create an account
          </Link>
        </p>
      </div>
    </Reveal>
  );
}

export default function LoginPage() {
  return (
    <div className="gv-auth-shell grid min-h-dvh grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(480px,1.15fr)]">
      <div className="flex items-center justify-center p-5 sm:p-10">
        <React.Suspense
          fallback={
            <div className="w-full max-w-[420px] h-[440px] rounded-3xl bg-[var(--surface)] animate-pulse" />
          }
        >
          <LoginForm />
        </React.Suspense>
      </div>

      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden border-l border-[var(--border)] bg-[#07090e] p-12 text-white">
        <img
          src="/images/vault-monolith.png"
          alt="GameVault 3D obsidian console monolith"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-90"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07090e] via-[#07090e]/35 to-[#07090e]/65"
        />

        <div className="relative z-10 flex items-center gap-2.5">
          <span className="h-2 w-2 rounded-full bg-[#38bdf8]" />
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-white/75">
            Track · Play · Complete · Compete
          </span>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <h2 className="text-4xl font-extrabold leading-[1.04] tracking-[-0.045em] text-white">
            Every trophy, hour, and session — in one vault.
          </h2>
          <div className="grid grid-cols-1 gap-3">
            {[
              { icon: ShieldCheck, label: "Verified PlayStation & Xbox sync without double-counting" },
              { icon: Trophy, label: "AI Trophy Hunting guides tuned to your exact unlocked list" },
              { icon: Sparkles, label: "Cinematic Gaming Wrapped and honest playtime analytics" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/45 px-4 py-3 text-xs text-white/85 backdrop-blur-md"
                >
                  <Icon className="h-4 w-4 shrink-0 text-[#38bdf8]" />
                  <span>{item.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
}
