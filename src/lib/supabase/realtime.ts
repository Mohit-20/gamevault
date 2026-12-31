"use client";

import * as React from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * Subscribes to real-time Supabase changes on notifications and sync_jobs
 * for the authenticated user. Gracefully no-ops in Local Demo Mode.
 */
export function useGameVaultRealtime(
  userId: string | undefined,
  enabled: boolean,
  onChange: () => void
) {
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;

  React.useEffect(() => {
    if (!enabled || !userId) return;
    const hasSupabase = Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );
    if (!hasSupabase) return;

    let supabase: ReturnType<typeof createSupabaseBrowserClient>;
    try {
      supabase = createSupabaseBrowserClient();
    } catch {
      return;
    }

    const channel = supabase
      .channel(`gamevault-user-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          onChangeRef.current();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "sync_jobs",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          onChangeRef.current();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [enabled, userId]);
}
