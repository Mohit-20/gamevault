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
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name: displayName.trim(),
            username: email.split("@")[0]?.replace(/[^a-zA-Z0-9_]/g, "").toLowerCase(),
          },
        },
      });
      if (authError) {
        setError(authError.message);
        return;
      }
      router.push("/");
      router.refresh();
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
          <h1 className="text-2xl font-extrabold tracking-tight">Create your GameVault</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            One library for PlayStation, Xbox, trophies, and sessions.
          </p>
        </div>

        <form onSubmit={handleSignup} className="space-y-4">
          {hasSupabase ? (
            <>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Display Name</label>
                <Input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex Mercer"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Email</label>
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Password</label>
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
              Configure Supabase credentials in <code>.env.local</code> to enable multi-user public registration.
            </p>
          )}
          {error && <p className="text-xs text-red-600">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading}>
            {hasSupabase ? (loading ? "Creating..." : "Create account") : "Open Local Demo"}
          </Button>
        </form>

        <p className="text-center text-xs text-[var(--text-secondary)]">
          Already have an account?{" "}
          <Link href="/auth/login" className="font-semibold text-[var(--text)] hover:underline">
            Sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}
