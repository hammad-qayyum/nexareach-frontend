"use client";

/**
 * Auto-drafts: what someone is writing (a new campaign, changes to one, an answer to a reply) is kept twice:
 * in this browser at once (nothing is lost if the network or the server is down), and on the server a couple of
 * seconds after typing stops and when leaving the page (so it follows the person to any computer). On opening
 * the form again, the newer of the two copies comes back. The backend removes a draft once its email is saved
 * or sent (see app/services/drafts.py).
 */

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, unwrap } from "@/lib/api/client";
import { useCurrentUser } from "@/lib/session";

export type DraftKind = "campaign" | "campaign_edit" | "reply";
export type DraftStatus = "idle" | "saving" | "saved" | "local";
export type Restored<T> = { data: T; at: string };

/** Typing stops for this long: the draft goes to the server. */
const SAVE_AFTER_MS = 2000;
/** The server couldn't be reached: try again this often (and as soon as the browser is back online). */
const RETRY_AFTER_MS = 15_000;
export const DRAFTS_KEY = ["drafts"] as const;

/** A key for a new campaign's draft. Not crypto.randomUUID: that needs https, and the app may run on http. */
export function newDraftKey(): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

type Local<T> = { data: T; savedAt: string };

function localKey(userId: number, kind: DraftKind, key: string) {
  return `nexareach.draft.${userId}.${kind}.${key}`;
}

// Browser storage can be missing or full (private windows): drafts then only go to the server.
function readLocal<T>(name: string): Local<T> | null {
  try {
    const raw = window.localStorage.getItem(name);
    return raw ? (JSON.parse(raw) as Local<T>) : null;
  } catch {
    return null;
  }
}

function writeLocal<T>(name: string, value: Local<T>) {
  try {
    window.localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // The server copy still works.
  }
}

function removeLocal(name: string) {
  try {
    window.localStorage.removeItem(name);
  } catch {
    // Nothing to remove.
  }
}

function draftUrl(kind: DraftKind, key: string) {
  return `/api/drafts/${kind}/${encodeURIComponent(key)}`;
}

/**
 * Loads a draft before its form is shown (an editor only reads its content once). `restored`: the newer of the
 * browser and server copies, if any; `server`: what the server holds, as JSON (null if nothing).
 */
export function useRestoredDraft<T>(kind: DraftKind, key: string | null, enabled = true) {
  const me = useCurrentUser();
  const query = useQuery({
    queryKey: [...DRAFTS_KEY, kind, key, me.id],
    enabled: enabled && !!key,
    // Read once when the form opens; after that the form's own state is the truth.
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const local = readLocal<T>(localKey(me.id, kind, key!));
      let server: { data: T; updated_at: string; title: string } | null = null;
      try {
        const found = await unwrap(api.GET("/api/drafts/{kind}/{key}", { params: { path: { kind, key: key! } } }));
        server = { data: found.data as unknown as T, updated_at: found.updated_at, title: found.title };
      } catch {
        // None saved (404), or the server can't be reached: the browser copy may still have it.
      }
      const serverNewer = server && (!local || new Date(server.updated_at) >= new Date(local.savedAt));
      const restored: Restored<T> | null = serverNewer
        ? { data: server!.data, at: server!.updated_at }
        : local
          ? { data: local.data, at: local.savedAt }
          : null;
      return { restored, server: server ? JSON.stringify(server.data) : null, title: server?.title ?? null };
    },
  });
  return {
    ready: !enabled || !key || query.isFetched,
    restored: query.data?.restored ?? null,
    server: query.data?.server ?? null,
    /** The server copy's temporary name. */
    title: query.data?.title ?? null,
  };
}

/**
 * Keeps `value` as a draft while it differs from `baseline` (the saved campaign, or an empty form/answer).
 * `server`: what the server already holds (from useRestoredDraft). `paused`: don't save (while the real Save
 * or Send is on its way).
 */
export function useAutoDraft<T>({
  kind,
  key,
  value,
  baseline,
  server,
  serverTitle = null,
  paused = false,
  enabled = true,
}: {
  kind: DraftKind;
  key: string | null;
  value: T;
  baseline: T;
  server: string | null;
  serverTitle?: string | null;
  paused?: boolean;
  enabled?: boolean;
}) {
  const me = useCurrentUser();
  const [status, setStatus] = useState<DraftStatus>("idle");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [title, setTitle] = useState<string | null>(serverTitle);
  const titleRef = useRef<string | null>(serverTitle);
  // Bumped to try a failed save again.
  const [retry, setRetry] = useState(0);
  const serialized = JSON.stringify(value);
  const base = JSON.stringify(baseline);
  const active = enabled && !!key;
  const local = key ? localKey(me.id, kind, key) : null;
  const url = key ? draftUrl(kind, key) : null;

  // Refs, so the leave handlers and timers always see the latest values.
  const latest = useRef(serialized);
  const baseRef = useRef(base);
  const lastSaved = useRef<string | null>(server);
  const pausedRef = useRef(paused);
  // The value last saved for real (Save / Send): no draft is kept for it, even before `baseline` catches up.
  const committedRef = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    latest.current = serialized;
    baseRef.current = base;
    pausedRef.current = paused;
  });

  /** Send the latest value to the server now. Returns its temporary name (null if not saved). */
  const flush = useCallback(
    async (leaving = false, force = false): Promise<string | null> => {
      clearTimeout(timer.current);
      const body = latest.current;
      const nothingNew = body === lastSaved.current || body === baseRef.current || body === committedRef.current;
      if (!active || !url) return null;
      if (nothingNew) return body === lastSaved.current ? titleRef.current : null;
      // While the real Save / Send is on its way; the change effect runs again once it's over.
      if (pausedRef.current && !leaving && !force) return null;
      setStatus("saving");
      try {
        const response = await fetch(url, {
          method: "PUT",
          credentials: "include",
          // Still sent when the page is closing (up to 64 KB; the browser copy covers anything bigger).
          keepalive: leaving,
          headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" },
          body: `{"data":${body}}`,
        });
        if (!response.ok) throw new Error(String(response.status));
        const saved = (await response.json()) as { title: string; updated_at: string };
        lastSaved.current = body;
        titleRef.current = saved.title;
        setTitle(saved.title);
        setSavedAt(saved.updated_at);
        setStatus("saved");
        return saved.title;
      } catch {
        setStatus("local"); // kept in this browser; tried again shortly
        if (!leaving) timer.current = setTimeout(() => setRetry((n) => n + 1), RETRY_AFTER_MS);
        return null;
      }
    },
    [active, url],
  );

  // Every change: into the browser at once, to the server once typing stops.
  useEffect(() => {
    if (!active || !local || !url) return;
    clearTimeout(timer.current);
    if (serialized === base || serialized === committedRef.current) {
      // Back to how it was (or just saved): no draft needed.
      removeLocal(local);
      if (lastSaved.current !== null) {
        lastSaved.current = null;
        void fetch(url, { method: "DELETE", credentials: "include", headers: { "X-Requested-With": "fetch" } }).catch(
          () => {},
        );
      }
      setStatus("idle");
      setSavedAt(null);
      return;
    }
    if (serialized === lastSaved.current) return;
    const at = new Date().toISOString();
    writeLocal(local, { data: JSON.parse(serialized) as T, savedAt: at });
    setSavedAt(at);
    setStatus("saving");
    timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
  }, [serialized, base, paused, retry, active, local, url, flush]);

  // Leaving: closing the tab, switching away, or this form closing (another reply, another page).
  useEffect(() => {
    if (!active) return;
    const leave = () => void flush(true);
    const hidden = () => {
      if (document.visibilityState === "hidden") leave();
    };
    const online = () => setRetry((n) => n + 1);
    window.addEventListener("pagehide", leave);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", hidden);
      leave();
    };
  }, [active, flush]);

  /** The email was saved or sent (the server already removed its draft): this value needs no draft. */
  const committed = useCallback(() => {
    committedRef.current = latest.current;
    clearTimeout(timer.current);
    if (local) removeLocal(local);
    lastSaved.current = null;
    setStatus("idle");
  }, [local]);

  /** Throw the draft away (the caller puts the form back to `baseline`). */
  const discard = useCallback(async () => {
    clearTimeout(timer.current);
    if (local) removeLocal(local);
    lastSaved.current = null;
    setStatus("idle");
    setSavedAt(null);
    if (url) await fetch(url, { method: "DELETE", credentials: "include", headers: { "X-Requested-With": "fetch" } });
  }, [local, url]);

  /** Save the draft right away (e.g. to name a campaign after it). Returns its temporary name. */
  const saveNow = useCallback(() => flush(false, true), [flush]);

  return { status, savedAt, title, committed, discard, saveNow };
}

/** Throw away a draft that isn't open in a form (the Campaigns page's list). */
export async function deleteDraft(userId: number, kind: DraftKind, key: string) {
  removeLocal(localKey(userId, kind, key));
  await unwrap(api.DELETE("/api/drafts/{kind}/{key}", { params: { path: { kind, key } } }));
}

/** "Draft saved 14:05", for next to a form's buttons. */
export function draftStatusText(status: DraftStatus, savedAt: string | null): string | null {
  const time = savedAt ? new Date(savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  if (status === "saving") return "Saving draft…";
  if (status === "saved") return `Draft saved ${time}`;
  if (status === "local") return `Draft kept in this browser ${time} (the server couldn't be reached; it tries again)`;
  return null;
}
