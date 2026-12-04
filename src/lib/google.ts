"use client";

import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api/client";

export const GOOGLE_STATUS_KEY = ["google", "status"] as const;

/** Which Google ways of adding a mailbox are ready (set up by an admin in Settings → Google). */
export function useGoogleStatus() {
  return useQuery({ queryKey: GOOGLE_STATUS_KEY, queryFn: () => unwrap(api.GET("/api/google/status")) });
}

/** Sends the browser to Google to sign in; Google sends it back to the Mailboxes page. */
export async function startGoogleConnect(mailboxId?: number) {
  const { url } = await unwrap(api.POST("/api/google/connect", { body: { mailbox_id: mailboxId ?? null } }));
  window.location.assign(url);
}

