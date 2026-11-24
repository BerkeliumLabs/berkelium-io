"use client";

import * as React from "react";
import { Calendar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type TimeRangePreset = "24h" | "7d" | "30d" | "custom";

export interface TimeRangeValue {
  preset: TimeRangePreset;
  start: string;
  end: string;
}

export function computePresetRange(preset: Exclude<TimeRangePreset, "custom">): {
  start: string;
  end: string;
} {
  const end = new Date();
  const hours = preset === "24h" ? 24 : preset === "7d" ? 24 * 7 : 24 * 30;
  const start = new Date(end.getTime() - hours * 3600 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}

function toDateInputValue(iso: string): string {
  return iso.slice(0, 10);
}

export function TimeRangePicker({
  value,
  onChange,
  className,
}: {
  value: TimeRangeValue;
  onChange: (next: TimeRangeValue) => void;
  className?: string;
}) {
  const [customStart, setCustomStart] = React.useState(() =>
    toDateInputValue(value.start),
  );
  const [customEnd, setCustomEnd] = React.useState(() =>
    toDateInputValue(value.end),
  );

  function selectPreset(preset: Exclude<TimeRangePreset, "custom">) {
    const { start, end } = computePresetRange(preset);
    setCustomStart(toDateInputValue(start));
    setCustomEnd(toDateInputValue(end));
    onChange({ preset, start, end });
  }

  function applyCustomRange(e: React.FormEvent) {
    e.preventDefault();
    if (!customStart || !customEnd) return;
    const startIso = new Date(`${customStart}T00:00:00.000Z`).toISOString();
    const endIso = new Date(`${customEnd}T23:59:59.999Z`).toISOString();
    onChange({ preset: "custom", start: startIso, end: endIso });
  }

  return (
    <div
      className={cn("flex flex-wrap items-center gap-2", className)}
      role="group"
      aria-label="Time range filter"
    >
      {(["24h", "7d", "30d"] as const).map((preset) => {
        const active = value.preset === preset;
        return (
          <Button
            key={preset}
            type="button"
            size="sm"
            variant={active ? "default" : "outline"}
            aria-pressed={active}
            onClick={() => selectPreset(preset)}
          >
            {preset === "24h"
              ? "Last 24h"
              : preset === "7d"
                ? "Last 7d"
                : "Last 30d"}
          </Button>
        );
      })}
      <Button
        type="button"
        size="sm"
        variant={value.preset === "custom" ? "default" : "outline"}
        aria-pressed={value.preset === "custom"}
        onClick={() =>
          onChange({
            preset: "custom",
            start: value.start,
            end: value.end,
          })
        }
      >
        <Calendar className="mr-1.5 size-3.5" aria-hidden="true" />
        Custom
      </Button>

      {value.preset === "custom" ? (
        <form
          onSubmit={applyCustomRange}
          className="flex flex-wrap items-center gap-2"
        >
          <label className="sr-only" htmlFor="analytics-start-date">
            Start date
          </label>
          <Input
            id="analytics-start-date"
            type="date"
            value={customStart}
            onChange={(e) => setCustomStart(e.target.value)}
            className="h-8 w-auto text-xs"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <label className="sr-only" htmlFor="analytics-end-date">
            End date
          </label>
          <Input
            id="analytics-end-date"
            type="date"
            value={customEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
            className="h-8 w-auto text-xs"
          />
          <Button type="submit" size="sm" variant="secondary">
            Apply
          </Button>
        </form>
      ) : null}
    </div>
  );
}
