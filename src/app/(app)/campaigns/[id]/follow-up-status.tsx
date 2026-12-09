"use client";

import { useQuery } from "@tanstack/react-query";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type Campaign, type Schemas, unwrap } from "@/lib/api/client";
import { formatRelative } from "@/lib/format";
import { followUpTiming } from "../campaign-form";
import { FOLLOW_UP_STOPS } from "../campaign-status";

type Progress = Schemas["FollowUpProgressOut"];
type Step = Schemas["FollowUpStepProgressOut"];

// Upcoming days listed before "and N more".
const DAYS_SHOWN = 14;

/** "13 Nov 2026, 11:00" in the campaign's timezone. */
function at(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

/** "Fri 13 Nov" for a day that is already in the campaign's timezone ("2026-11-13"). */
function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

function people(n: number): string {
  return n === 1 ? "1 person" : `${n.toLocaleString()} people`;
}

function stepState(s: Step): { label: string; variant: "default" | "secondary" | "outline" } {
  if (s.due_now > 0 || s.sending > 0) return { label: "Sending now", variant: "default" };
  if (s.scheduled > 0) return { label: s.sent > 0 ? "In progress" : "Next", variant: "secondary" };
  if (s.coming_later > 0) return { label: "Not started", variant: "outline" };
  if (s.sent > 0 || s.failed > 0) return { label: "Done", variant: "outline" };
  return { label: "Not started", variant: "outline" };
}

function headline(c: Campaign, p: Progress): string {
  const tz = p.timezone;
  if (!p.enabled && p.people_in_progress === 0) {
    return p.steps.some((s) => s.sent > 0) ? "Follow-ups are switched off. Nothing more goes out." : "Follow-ups are switched off.";
  }
  if (c.status === "PAUSED" && p.people_in_progress > 0) {
    return `Paused: no follow-ups go out until you resume. ${people(p.people_in_progress)} still have one to come.`;
  }
  if (c.status === "CANCELLED") return "Cancelled: no more follow-ups go out.";
  const current = p.steps.find((s) => s.step === p.current_step);
  if (current && (current.due_now > 0 || current.sending > 0)) {
    return `Now on follow-up ${current.step}: ${people(current.due_now + current.sending)} due, going out during sending hours.`;
  }
  if (current && p.next_at) {
    return `Next up: follow-up ${current.step}. The first one goes out ${at(p.next_at, tz)} (${formatRelative(p.next_at)}).`;
  }
  if (p.waiting_for_first_email > 0) {
    return `Follow-ups start after the first emails: ${people(p.waiting_for_first_email)} still waiting for their first email.`;
  }
  return p.steps.some((s) => s.sent > 0) ? "All follow-ups are done." : "No follow-ups to send.";
}

export function FollowUpStatus({ campaign: c }: { campaign: Campaign }) {
  const progress = useQuery({
    queryKey: ["campaigns", c.id, "follow-ups"],
    queryFn: () =>
      unwrap(api.GET("/api/campaigns/{campaign_id}/follow-ups", { params: { path: { campaign_id: c.id } } })),
    refetchInterval: c.status === "RUNNING" ? 30_000 : false,
  });

  if (progress.error) return <QueryError error={progress.error} onRetry={() => progress.refetch()} />;
  if (progress.isPending) return <Skeleton className="h-48" />;
  const p = progress.data;
  const tz = p.timezone;
  const stoppedTotal = Object.values(p.stopped).reduce((n, v) => n + v, 0);
  const stats = [
    { label: "Current follow-up", value: p.current_step ? `${p.current_step} of ${p.steps.length}` : "–" },
    { label: "People still getting follow-ups", value: (p.people_in_progress + (p.enabled ? p.waiting_for_first_email : 0)).toLocaleString() },
    { label: "Follow-up emails left", value: p.emails_left.toLocaleString() },
    { label: "Got every follow-up", value: p.finished.toLocaleString() },
    { label: "Stopped early", value: stoppedTotal.toLocaleString() },
  ];
  const days = p.by_day.slice(0, DAYS_SHOWN);
  const moreDays = new Set(p.by_day.slice(DAYS_SHOWN).map((d) => d.day)).size;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Follow-ups</CardTitle>
        <CardDescription>{headline(c, p)}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {stats.map((s) => (
            <div key={s.label} className="grid gap-0.5">
              <span className="text-xs text-muted-foreground">{s.label}</span>
              <span className="text-2xl font-semibold tabular-nums">{s.value}</span>
            </div>
          ))}
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Follow-up</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Sent</TableHead>
              <TableHead className="text-right">Due now</TableHead>
              <TableHead className="text-right">Scheduled</TableHead>
              <TableHead className="text-right">Still to come</TableHead>
              <TableHead className="text-right">Failed</TableHead>
              <TableHead>When</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {p.steps.map((s) => {
              const state = stepState(s);
              return (
                <TableRow key={s.step}>
                  <TableCell className="align-top">
                    <div className="font-medium">Follow-up {s.step}</div>
                    <div className="text-xs text-muted-foreground">
                      {s.delay_days === null ? "Removed from the campaign" : followUpTiming(s.step - 1, s.delay_days)}
                    </div>
                  </TableCell>
                  <TableCell className="align-top">
                    <Badge variant={state.variant}>{state.label}</Badge>
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums">{s.sent.toLocaleString()}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">
                    {(s.due_now + s.sending).toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums">{s.scheduled.toLocaleString()}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">{s.coming_later.toLocaleString()}</TableCell>
                  <TableCell className="text-right align-top tabular-nums">
                    {s.failed > 0 ? <span className="text-destructive">{s.failed.toLocaleString()}</span> : 0}
                  </TableCell>
                  <TableCell className="grid gap-0.5 align-top text-xs text-muted-foreground">
                    {s.first_sent_at && s.last_sent_at && (
                      <span>
                        Sent {at(s.first_sent_at, tz)}
                        {s.last_sent_at !== s.first_sent_at && ` to ${at(s.last_sent_at, tz)}`}
                      </span>
                    )}
                    {s.sends_from && <span>Next one goes out {at(s.sends_from, tz)}</span>}
                    {s.last_due_at && s.first_due_at && s.last_due_at !== s.first_due_at && (
                      <span>Last one due {at(s.last_due_at, tz)}</span>
                    )}
                    {s.retrying > 0 && <span>{people(s.retrying)} being retried after a temporary error</span>}
                    {s.coming_later > 0 && !s.sends_from && (
                      <span>Starts once {s.step === 1 ? "the first emails" : `follow-up ${s.step - 1}`} go out</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="grid content-start gap-2">
            <h3 className="text-sm font-medium">Coming up</h3>
            {days.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing scheduled.</p>
            ) : (
              <ul className="grid gap-1 text-sm">
                {days.map((d) => (
                  <li key={`${d.day}-${d.step}`} className="flex justify-between gap-4">
                    <span>
                      {dayLabel(d.day)} · follow-up {d.step}
                    </span>
                    <span className="tabular-nums text-muted-foreground">{people(d.count)}</span>
                  </li>
                ))}
                {moreDays > 0 && (
                  <li className="text-muted-foreground">
                    and {moreDays} more day{moreDays === 1 ? "" : "s"}
                  </li>
                )}
              </ul>
            )}
          </div>
          <div className="grid content-start gap-2">
            <h3 className="text-sm font-medium">Stopped early</h3>
            {stoppedTotal === 0 ? (
              <p className="text-sm text-muted-foreground">Nobody yet.</p>
            ) : (
              <ul className="grid gap-1 text-sm">
                {Object.entries(p.stopped)
                  .sort((a, b) => b[1] - a[1])
                  .map(([reason, n]) => (
                    <li key={reason} className="flex justify-between gap-4">
                      <span>{FOLLOW_UP_STOPS[reason] ?? reason}</span>
                      <span className="tabular-nums text-muted-foreground">{people(n)}</span>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          Times are in {tz}
          {c.use_lead_timezone ? " (each person gets theirs in their own sending hours, so times are approximate)" : ""}.
          A follow-up goes out at its due time, or at the next sending hour after it. Mailbox daily limits and the
          per-company daily limit can move some later.
        </p>
      </CardContent>
    </Card>
  );
}
