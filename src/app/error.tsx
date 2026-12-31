"use client";

import * as React from "react";
import { Button, Card } from "@/components/ui/primitives";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center p-4">
      <Card className="mx-auto max-w-md space-y-3 p-6 text-center">
        <h1 className="text-lg font-bold text-[var(--text)]">Something went wrong</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          {error.message || "An unexpected error occurred while rendering this page."}
        </p>
        <div className="flex justify-center gap-2 pt-2">
          <Button variant="primary" onClick={() => reset()}>
            Try again
          </Button>
          <Button variant="secondary" onClick={() => { window.location.reload(); }}>
            Reload page
          </Button>
        </div>
      </Card>
    </div>
  );
}
