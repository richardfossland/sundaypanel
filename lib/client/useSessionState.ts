"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useChannel } from "@/lib/client/useChannel";
import { channels } from "@/lib/realtime";
import { getJson } from "@/lib/client/api";
import { Refetcher } from "@/lib/client/refetch";
import type { ModeratorState } from "@/lib/types";

/** State shape returned by /api/state. We type it as the moderator superset:
 * questions carry the optional AI-moderation fields (cluster_id/flag_reason/
 * suggested_body) on the moderator path; the public path strips them
 * server-side (toPublicQuestion), so they're simply undefined there. Polls and
 * the active poll (with tallies) are present on both paths. */
type SessionState = ModeratorState;

/** Every vote is a hint to EVERY phone, and every fetch is 4–6 queries: 100
 * people voting used to mean 100 × 100 full fetches. The audience now collects
 * the hints into at most one fetch per 3 s, spread out; the big screen and the
 * moderator (one client each) follow within a second. */
const AUDIENCE = { jitterMs: 800, minGapMs: 3000 };
const SCREEN = { minGapMs: 1000 };

/** Poll + realtime-hint state for a session. Broadcast events trigger an
 * immediate refetch; a slow poll (15 s) is the safety net if realtime drops.
 * Pass organiserCode to get the moderator view (includes hidden). */
export function useSessionState(
  sessionId: string | null,
  organiserCode?: string | null,
  audience = false,
) {
  const [state, setState] = useState<SessionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refetcher = useRef<Refetcher | null>(null);

  const load = useCallback(async () => {
    if (!sessionId) return;
    try {
      const qs = new URLSearchParams({ sessionId });
      if (organiserCode) qs.set("organiserCode", organiserCode);
      const data = await getJson<SessionState>(`/api/state?${qs}`);
      setState(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ukjent_feil");
    }
  }, [sessionId, organiserCode]);

  useEffect(() => {
    const r = new Refetcher(load, audience ? AUDIENCE : SCREEN);
    refetcher.current = r;
    r.now();
    const t = setInterval(() => r.request(), 15_000);
    return () => {
      clearInterval(t);
      r.dispose();
    };
  }, [load, audience]);

  /** Own action (sent, voted) → fetch at once. */
  const refetch = useCallback(() => refetcher.current?.now(), []);

  useChannel(sessionId ? channels.session(sessionId) : null, () => {
    refetcher.current?.request();
  });

  return { state, error, refetch };
}
