"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { EnrichedSpan } from "@/lib/trace-types";
import { formatMs, formatTimestamp, phaseAt } from "@/lib/trace-parser";
import { Button } from "@/components/ui/button";
import { Play, Pause, SkipBack, SkipForward, RotateCcw } from "lucide-react";

interface TimelineSliderProps {
  spans: EnrichedSpan[];
  range: { min: number; max: number; total: number } | null;
  currentTime: number | null;
  onTimeChange: (t: number | null) => void;
}

const PLAY_SPEEDS = [1, 2, 5, 10]; // multiplier on real time

export function TimelineSlider({
  spans,
  range,
  currentTime,
  onTimeChange,
}: TimelineSliderProps) {
  const [playing, setPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number | null>(null);

  // Sorted span start times for "step" navigation
  const sortedStarts = useRef<number[]>([]);
  useEffect(() => {
    sortedStarts.current = [...spans].map((s) => s.start_ms).sort((a, b) => a - b);
  }, [spans]);

  const isLive = currentTime != null;

  const togglePlay = useCallback(() => {
    if (!range) return;
    if (!isLive) {
      onTimeChange(range.min);
    }
    setPlaying((p) => !p);
  }, [range, isLive, onTimeChange]);

  // Animation loop — uses a ref for currentTime so the effect doesn't
  // restart every frame (which would freeze the animation).
  const currentTimeRef = useRef<number | null>(currentTime);
  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    if (!playing || !range) return;
    lastTickRef.current = null;
    const tick = (now: number) => {
      if (lastTickRef.current == null) lastTickRef.current = now;
      const dt = now - lastTickRef.current;
      lastTickRef.current = now;
      const speed = PLAY_SPEEDS[speedIdx];
      // Advance at speed * 0.1 of real time so users can see things
      const advance = dt * speed * 0.1;
      const baseT = currentTimeRef.current ?? range.min;
      const newT = baseT + advance;
      if (newT >= range.max) {
        onTimeChange(range.max);
        setPlaying(false);
        return;
      }
      onTimeChange(newT);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, speedIdx, range, onTimeChange]);

  // Reset to full view
  const reset = useCallback(() => {
    setPlaying(false);
    onTimeChange(null);
  }, [onTimeChange]);

  // Jump to previous / next span start
  const stepBack = useCallback(() => {
    if (!range || sortedStarts.current.length === 0) return;
    const t = currentTime ?? range.min;
    const prev = [...sortedStarts.current].reverse().find((s) => s < t - 5);
    onTimeChange(prev ?? range.min);
  }, [range, currentTime, onTimeChange]);

  const stepForward = useCallback(() => {
    if (!range || sortedStarts.current.length === 0) return;
    const t = currentTime ?? range.min;
    const next = sortedStarts.current.find((s) => s > t + 5);
    onTimeChange(next ?? range.max);
  }, [range, currentTime, onTimeChange]);

  if (!range) {
    return (
      <div className="px-3 py-2 text-xs text-muted-foreground border-t border-border bg-card">
        No timeline data
      </div>
    );
  }

  const t = currentTime ?? range.min;
  const pct = ((t - range.min) / range.total) * 100;

  // Compute active count at current time
  let activeCount = 0;
  let activeErrCount = 0;
  let completedCount = 0;
  for (const s of spans) {
    const p = phaseAt(s, t);
    if (p === "active") activeCount++;
    else if (p === "active_error") {
      activeCount++;
      activeErrCount++;
    } else if (p === "completed" || p === "completed_error") completedCount++;
  }

  return (
    <div className="border-t border-border bg-card/95 backdrop-blur px-3 py-2.5">
      <div className="flex items-center gap-2 mb-1.5">
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            onClick={stepBack}
            title="Previous span start"
            disabled={!isLive}
          >
            <SkipBack className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="default"
            size="sm"
            className="h-7 w-7 p-0"
            onClick={togglePlay}
            title={playing ? "Pause" : "Play"}
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            onClick={stepForward}
            title="Next span start"
            disabled={!isLive}
          >
            <SkipForward className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            onClick={reset}
            title="Reset to full view (no scrubbing)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => setSpeedIdx((i) => (i + 1) % PLAY_SPEEDS.length)}
          title="Cycle playback speed"
        >
          {PLAY_SPEEDS[speedIdx]}×
        </Button>

        <div className="flex-1" />

        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-muted-foreground">t =</span>
          <span className="text-foreground font-semibold">{formatTimestamp(t)}</span>
          <span className="text-muted-foreground">({formatMs(t - range.min)} in)</span>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] font-mono ml-2">
          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            active: {activeCount}
          </span>
          {activeErrCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300">
              err: {activeErrCount}
            </span>
          )}
          <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
            done: {completedCount}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="range"
          min={range.min}
          max={range.max}
          step={range.total / 1000}
          value={t}
          onChange={(e) => {
            setPlaying(false);
            onTimeChange(Number(e.target.value));
          }}
          className="flex-1 h-1.5 cursor-pointer accent-emerald-500"
          style={{
            background: `linear-gradient(to right, #10b981 0%, #10b981 ${pct}%, hsl(var(--border)) ${pct}%, hsl(var(--border)) 100%)`,
            borderRadius: 999,
            appearance: "none",
          }}
        />
      </div>

      {/* Mini gantt strip */}
      <div className="mt-2 relative h-3 bg-muted/40 rounded-sm overflow-hidden">
        {spans.map((s) => {
          const left = ((s.start_ms - range.min) / range.total) * 100;
          const w = Math.max(0.3, ((s.end_ms - s.start_ms) / range.total) * 100);
          const isErr = s.isError;
          return (
            <div
              key={s.context.span_id}
              title={`${s.name} (${formatMs(s.duration_ms)})`}
              className="absolute top-0 h-full"
              style={{
                left: `${left}%`,
                width: `${w}%`,
                backgroundColor: isErr ? "#ef4444" : categoryColor(s.category),
                opacity: 0.65,
                borderLeft: "1px solid rgba(0,0,0,0.3)",
              }}
            />
          );
        })}
        {/* Playhead */}
        {isLive && (
          <div
            className="absolute top-0 bottom-0 w-px bg-yellow-300"
            style={{ left: `${pct}%` }}
          />
        )}
      </div>
    </div>
  );
}

function categoryColor(cat: string): string {
  const map: Record<string, string> = {
    root: "#1e293b",
    agent_run: "#7c3aed",
    invoke_agent: "#6d28d9",
    workflow: "#0891b2",
    task: "#0284c7",
    node: "#16a34a",
    llm_call: "#d97706",
    tool_call: "#dc2626",
    other: "#64748b",
  };
  return map[cat] || map.other;
}
