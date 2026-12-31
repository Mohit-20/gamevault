"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Gamepad2, ShieldCheck, Sparkles, Trophy } from "lucide-react";
import { Button, Input } from "@/components/ui/primitives";
import { Reveal } from "@/components/ui/spatial";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export default function SignupPage() {
  const router = useRouter();

  const [displayName, setDisplayName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState(false);
  const [loading, setLoading] = React.useState(false);

  const hasSupabase = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!hasSupabase) {
      router.push("/");
      return;
    }

    setLoading(true);
    setError(null);
    setSuccess(false);

    try {
      const supabase = createSupabaseBrowserClient();

      const { data, error: authError } =
        await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
            data: {
              display_name: displayName.trim(),
              username: email
                .split("@")[0]
                ?.replace(/[^a-zA-Z0-9_]/g, "")
                .toLowerCase(),
            },
          },
        });

      if (authError) {
        setError(authError.message);
        return;
      }

      if (data.session) {
        router.push("/");
        router.refresh();
        return;
      }

      setSuccess(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="gv-auth-shell grid min-h-dvh grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(480px,1.15fr)]">
      <div className="flex items-center justify-center p-5 sm:p-10">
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
                  Create your vault
                </h1>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  One library for PlayStation, Xbox, trophies, and sessions.
                </p>
              </div>
            </div>

            {success ? (
              <div className="space-y-4 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-5 text-center">
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
                <h2 className="font-bold text-lg text-[var(--text)]">Check your email</h2>
                <p className="text-sm text-[var(--text-secondary)]">
                  We&apos;ve sent a confirmation link to <strong>{email}</strong>. Verify your email to finish creating your GameVault account.
                </p>
                <Link
                  href="/auth/login"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--accent)] hover:underline underline-offset-4"
                >
                  Go to Sign in <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSignup} className="space-y-4">
                {hasSupabase ? (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                        Display Name
                      </label>
                      <Input
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Alex Mercer"
                        className="h-11 rounded-xl"
                      />
                    </div>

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
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="h-11 rounded-xl"
                      />
                    </div>
                  </>
                ) : (
                  <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                    Configure Supabase credentials in .env.local to enable multi-user public registration.
                  </p>
                )}

                {error && (
                  <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                    {error}
                  </div>
                )}

                <Button type="submit" size="lg" className="w-full rounded-xl" disabled={loading} loading={loading}>
                  {loading ? "Creating..." : "Create account"}
                  {!loading && <ArrowRight className="h-4 w-4" />}
                </Button>
              </form>
            )}

            {!success && (
              <p className="text-center text-xs text-[var(--text-secondary)]">
                Already have an account?{" "}
                <Link
                  href="/auth/login"
                  className="font-semibold text-[var(--accent)] hover:underline underline-offset-4"
                >
                  Sign in
                </Link>
              </p>
            )}
          </div>
        </Reveal>
      </div>

      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden border-l border-[var(--border)] bg-[#07090e] p-12 text-white">
        <img
          src="/images/trophy-monolith.png"
          alt="GameVault 3D platinum and gold trophy sculpture"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-90"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07090e] via-[#07090e]/35 to-[#07090e]/65"
        />

        <div className="relative z-10 flex items-center gap-2.5">
          <span className="h-2 w-2 rounded-full bg-[#f5b942]" />
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-white/75">
            Next-Gen Gaming Library
          </span>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <h2 className="text-4xl font-extrabold leading-[1.04] tracking-[-0.045em] text-white">
            Built for completionists and collectors.
          </h2>
          <div className="grid grid-cols-1 gap-3">
            {[
              { icon: ShieldCheck, label: "Encrypted per-user API keys & platform credentials" },
              { icon: Trophy, label: "Separated PlayStation Trophy tiers and Xbox Gamerscore" },
              { icon: Sparkles, label: "Track live sessions, backlog priorities, and yearly wraps" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/45 px-4 py-3 text-xs text-white/85 backdrop-blur-md"
                >
                  <Icon className="h-4 w-4 shrink-0 text-[#f5b942]" />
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
