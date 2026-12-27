
"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Gamepad2 } from "lucide-react";
import { Button, Card, Input } from "@/components/ui/primitives";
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
    <div className="flex min-h-screen items-center justify-center p-4 bg-[var(--bg)]">
      <Card className="w-full max-w-md p-8 space-y-6">
        <div className="flex flex-col items-center text-center gap-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--text)] text-[var(--bg)]">
            <Gamepad2 className="h-6 w-6" />
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight">
            Create your GameVault
          </h1>

          <p className="text-xs text-[var(--text-secondary)]">
            One library for PlayStation, Xbox, trophies, and sessions.
          </p>
        </div>

        {success ? (
          <div className="space-y-4 text-center">
            <div className="text-3xl">✉️</div>

            <h2 className="font-bold text-lg">
              Check your email
            </h2>

            <p className="text-sm text-[var(--text-secondary)]">
              We've sent a confirmation link to{" "}
              <strong>{email}</strong>. Verify your email to
              finish creating your GameVault account.
            </p>

            <Link
              href="/auth/login"
              className="block text-sm font-semibold hover:underline"
            >
              Go to Sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSignup} className="space-y-4">
            {hasSupabase ? (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Display Name
                  </label>
                  <Input
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex Mercer"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Email
                  </label>
                  <Input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Password
                  </label>
                  <Input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              </>
            ) : (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                Configure Supabase credentials in .env.local
                to enable multi-user public registration.
              </p>
            )}

            {error && (
              <p className="text-xs text-red-600">{error}</p>
            )}

            <Button
              type="submit"
              className="w-full"
              disabled={loading}
            >
              {loading
                ? "Creating..."
                : "Create account"}
            </Button>
          </form>
        )}

        {!success && (
          <p className="text-center text-xs text-[var(--text-secondary)]">
            Already have an account?{" "}
            <Link
              href="/auth/login"
              className="font-semibold text-[var(--text)] hover:underline"
            >
              Sign in
            </Link>
          </p>
        )}
      </Card>
    </div>
  );
}
