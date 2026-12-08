"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type SharedDashboard = {
  id: string;
  title: string;
  updatedAt?: string;
  widgets: Array<{ id: string; kind: string; title: string }>;
};

export default function SharedDashboardPage() {
  const params = useParams();
  const token = typeof params.token === "string" ? params.token : "";
  const [dash, setDash] = useState<SharedDashboard | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    const supabase = createClient();
    void (async () => {
      try {
        const { data } = await supabase.rpc("read_shared_dashboard", { p_token: token });
        setDash((data as SharedDashboard | null) ?? null);
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-cu-page text-xs text-cu-text-muted">
        Loading shared dashboard…
      </main>
    );
  }

  if (!dash) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-cu-page p-6 text-center text-cu-text">
        <h1 className="text-base font-semibold">Shared dashboard unavailable</h1>
        <p className="mt-1 text-xs text-cu-text-muted">This public link is disabled or invalid.</p>
      </main>
    );
  }

  return (
    <main data-testid="public-dashboard-view" className="min-h-screen bg-cu-page text-cu-text">
      <header className="flex h-12 items-center justify-between border-b border-cu-border bg-cu-surface px-5">
        <div className="flex items-center gap-2">
          <span className="rounded bg-cu-accent-soft px-2 py-0.5 text-[11px] font-semibold text-cu-accent-text">
            Public Dashboard
          </span>
          <h1 className="text-sm font-semibold">{dash.title}</h1>
        </div>
        <span className="text-xs text-cu-text-muted">{dash.widgets.length} cards</span>
      </header>
      <div className="mx-auto grid max-w-6xl gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
        {dash.widgets.map((w) => (
          <div key={w.id} className="rounded-xl border border-cu-border bg-cu-surface p-4 shadow-cu-1">
            <h2 className="text-xs font-semibold text-cu-text">{w.title}</h2>
            <p className="mt-2 text-xs text-cu-text-muted capitalize">Card type: {w.kind.replaceAll("_", " ")}</p>
          </div>
        ))}
      </div>
    </main>
  );
}
