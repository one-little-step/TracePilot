"use client";

import { useMemo } from "react";
import type { EnrichedSpan, TraceStats } from "@/lib/trace-types";
import { computeStats, formatMs } from "@/lib/trace-parser";
import { Badge } from "@/components/ui/badge";
import { AlertCircle, Activity, Clock, Coins, Layers } from "lucide-react";

interface StatsBarProps {
  spans: EnrichedSpan[];
  stats: TraceStats;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  highlightErrorPath: boolean;
  onHighlightErrorPathChange: (v: boolean) => void;
  matchCount: number;
  viewMode: "tree" | "waterfall";
  onViewModeChange: (v: "tree" | "waterfall") => void;
}

export function StatsBar({
  spans,
  stats,
  searchQuery,
  onSearchChange,
  highlightErrorPath,
  onHighlightErrorPathChange,
  matchCount,
  viewMode,
  onViewModeChange,
}: StatsBarProps) {
  const errorPct = stats.totalSpans > 0 ? (stats.errors / stats.totalSpans) * 100 : 0;

  return (
    <div className="flex items-center gap-3 px-3 py-1.5 border-b border-border bg-card/30 text-xs flex-wrap">
      <StatChip
        icon={<Layers className="h-3 w-3" />}
        label="spans"
        value={String(stats.totalSpans)}
        color="text-sky-600 dark:text-sky-400"
      />
      <StatChip
        icon={<AlertCircle className="h-3 w-3" />}
        label="errors"
        value={`${stats.errors} (${errorPct.toFixed(0)}%)`}
        color={stats.errors > 0 ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}
      />
      <StatChip
        icon={<Activity className="h-3 w-3" />}
        label="LLM calls"
        value={String(stats.llmCalls)}
        color="text-amber-600 dark:text-amber-400"
      />
      <StatChip
        icon={<Clock className="h-3 w-3" />}
        label="wall"
        value={formatMs(stats.totalDurationMs)}
        color="text-emerald-600 dark:text-emerald-400"
      />
      <StatChip
        icon={<Coins className="h-3 w-3" />}
        label="tokens"
        value={`${stats.totalInputTokens}/${stats.totalOutputTokens}`}
        color="text-purple-600 dark:text-purple-400"
      />

      <div className="flex-1" />

      {/* View mode toggle */}
      <div className="flex items-center gap-0 bg-muted/60 rounded-md p-0.5 border border-border">
        <button
          type="button"
          onClick={() => onViewModeChange("tree")}
          className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
            viewMode === "tree"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Tree
        </button>
        <button
          type="button"
          onClick={() => onViewModeChange("waterfall")}
          className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
            viewMode === "waterfall"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Waterfall
        </button>
      </div>

      <label className="flex items-center gap-1.5 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={highlightErrorPath}
          onChange={(e) => onHighlightErrorPathChange(e.target.checked)}
          className="h-3 w-3 accent-red-500"
        />
        <span className="text-muted-foreground">highlight error path</span>
      </label>

      <div className="flex items-center gap-1">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search spans…"
          className="h-7 w-44 px-2 text-xs rounded-md border border-border bg-background focus:outline-none focus:ring-1 focus:ring-ring"
        />
        {searchQuery && (
          <Badge variant="secondary" className="text-[10px] h-5">
            {matchCount} match{matchCount === 1 ? "" : "es"}
          </Badge>
        )}
      </div>
    </div>
  );
}

function StatChip({
  icon,
  label,
  value,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="flex items-center gap-1">
      <span className={color}>{icon}</span>
      <span className="text-muted-foreground">{label}:</span>
      <span className={`font-mono font-semibold ${color}`}>{value}</span>
    </div>
  );
}
