"use client";

import { PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** "Fri 25 Dec 2026" for an ISO day ("2026-12-25"), without timezone shifts. */
export function dayOffLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** A list of days off (ISO dates): pick a day to add it, click × to take it off. Past days are shown faded. */
export function DayOffList({
  id,
  value,
  onChange,
  disabled = false,
  max = 366,
}: {
  id: string;
  value: string[];
  onChange: (days: string[]) => void;
  disabled?: boolean;
  max?: number;
}) {
  const [picked, setPicked] = useState("");
  const now = today();
  const add = () => {
    if (!picked || value.includes(picked) || value.length >= max) return;
    onChange([...value, picked].sort());
    setPicked("");
  };
  const past = value.filter((d) => d < now);

  return (
    <div className="grid gap-3">
      {!disabled && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={id}
            type="date"
            value={picked}
            onChange={(e) => setPicked(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            className="w-44"
          />
          <Button type="button" variant="outline" size="sm" onClick={add} disabled={!picked || value.includes(picked)}>
            <PlusIcon data-icon="inline-start" /> Add day
          </Button>
          {past.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange(value.filter((d) => d >= now))}
            >
              Remove past days ({past.length})
            </Button>
          )}
        </div>
      )}
      {value.length === 0 ? (
        <p className="text-sm text-muted-foreground">No days off.</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5" aria-label="Days off">
          {value.map((d) => (
            <li key={d}>
              <Badge variant="outline" className={d < now ? "gap-1 opacity-60" : "gap-1"}>
                {dayOffLabel(d)}
                {!disabled && (
                  <button
                    type="button"
                    className="-mr-1 rounded-sm p-0.5 hover:bg-muted"
                    aria-label={`Remove ${dayOffLabel(d)}`}
                    onClick={() => onChange(value.filter((x) => x !== d))}
                  >
                    <XIcon className="size-3" />
                  </button>
                )}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
