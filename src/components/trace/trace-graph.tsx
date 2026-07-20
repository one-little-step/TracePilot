"use client";

import { useMemo, useRef, useState, useCallback, useEffect } from "react";
import type { EnrichedSpan, TimelinePhase } from "@/lib/trace-types";
import { phaseAt, formatMs } from "@/lib/trace-parser";
import { ChevronRight } from "lucide-react";

interface TraceGraphProps {
  spans: EnrichedSpan[];
  roots: EnrichedSpan[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  currentTime?: number | null;
  searchQuery: string;
  highlightErrorPath: boolean;
  viewMode?: "tree" | "waterfall";
  /** Nodes highlighted by the AI agent (via highlight_nodes tool). These get a pulsing glow. */
  highlightedNodes?: Set<string>;
  /** Map of node ID → glow color (from highlight artifacts). Falls back to cyan. */
  highlightedNodeColors?: Map<string, string>;
}

// ============================================================
// PALETTE — higher saturation, modern observability look
// ============================================================
const CATEGORY_STYLE: Record<
  string,
  { fill: string; fillDark: string; border: string; text: string; label: string }
> = {
  root:         { fill: "#0f172a", fillDark: "#020617", border: "#334155", text: "#f1f5f9", label: "root" },
  agent_run:    { fill: "#7c3aed", fillDark: "#5b21b6", border: "#a78bfa", text: "#ffffff", label: "agent run" },
  invoke_agent: { fill: "#6d28d9", fillDark: "#4c1d95", border: "#a78bfa", text: "#ffffff", label: "invoke agent" },
  workflow:     { fill: "#0891b2", fillDark: "#155e75", border: "#22d3ee", text: "#ffffff", label: "workflow" },
  task:         { fill: "#0284c7", fillDark: "#075985", border: "#38bdf8", text: "#ffffff", label: "task" },
  node:         { fill: "#059669", fillDark: "#065f46", border: "#34d399", text: "#ffffff", label: "node" },
  llm_call:     { fill: "#d97706", fillDark: "#b45309", border: "#fbbf24", text: "#ffffff", label: "LLM call" },
  tool_call:    { fill: "#dc2626", fillDark: "#991b1b", border: "#f87171", text: "#ffffff", label: "tool" },
  other:        { fill: "#475569", fillDark: "#1e293b", border: "#94a3b8", text: "#ffffff", label: "other" },
};

const ERROR_FILL = "#b91c1c";
const ERROR_FILL_DARK = "#7f1d1d";
const ERROR_BORDER = "#ef4444";

// ============================================================
// PHASE STYLE — distinct colors for each timeline phase.
// Used when the user is scrubbing the timeline so they can instantly
// see which spans are active / completed / not-yet-started.
// ============================================================
const PHASE_STYLE: Record<
  TimelinePhase,
  { fill: string; border: string; text: string }
> = {
  active:           { fill: "#10b981", border: "#059669", text: "#ffffff" }, // green
  active_error:     { fill: "#ef4444", border: "#b91c1c", text: "#ffffff" }, // red
  completed:        { fill: "#bae6fd", border: "#0284c7", text: "#0c4a6e" }, // light blue
  completed_error:  { fill: "#fecaca", border: "#b91c1c", text: "#7f1d1d" }, // light red
  not_started:      { fill: "#e2e8f0", border: "#94a3b8", text: "#475569" }, // light grey
};

// ============================================================
// LAYOUT CONSTANTS
// ============================================================
const NODE_W = 230;
const NODE_H = 72;
const X_GAP = 64;
const Y_GAP = 36;

const CANVAS_PAD_X = 60;
const CANVAS_PAD_Y = 50;

interface LayoutNode {
  span: EnrichedSpan;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LayoutResult {
  nodes: LayoutNode[];
  edges: { from: LayoutNode; to: LayoutNode }[];
  width: number;
  height: number;
}

// ---------- Tree layout (tidy tree algorithm) ----------
function layoutTree(roots: EnrichedSpan[]): LayoutResult {
  const nodes: LayoutNode[] = [];
  const edges: { from: LayoutNode; to: LayoutNode }[] = [];

  // 1) Compute subtree height (sum of leaf heights)
  function subtreeHeight(n: EnrichedSpan): number {
    if (n.children.length === 0) return NODE_H;
    return n.children.reduce((acc, c) => acc + subtreeHeight(c), 0) +
      Y_GAP * Math.max(0, n.children.length - 1);
  }

  // 2) Walk and assign positions
  function place(n: EnrichedSpan, depth: number, centerY: number): LayoutNode {
    const x = CANVAS_PAD_X + depth * (NODE_W + X_GAP);
    const ln: LayoutNode = { span: n, x, y: centerY - NODE_H / 2, width: NODE_W, height: NODE_H };
    nodes.push(ln);

    if (n.children.length === 0) return ln;

    const childHeights = n.children.map(subtreeHeight);
    const totalChildHeight = childHeights.reduce((a, b) => a + b, 0) + Y_GAP * (n.children.length - 1);
    let cursorY = centerY - totalChildHeight / 2;

    for (let i = 0; i < n.children.length; i++) {
      const childCenter = cursorY + childHeights[i] / 2;
      const childLn = place(n.children[i], depth + 1, childCenter);
      edges.push({ from: ln, to: childLn });
      cursorY += childHeights[i] + Y_GAP;
    }
    return ln;
  }

  let cursorY = CANVAS_PAD_Y;
  let maxX = 0;
  for (const root of roots) {
    const sh = subtreeHeight(root);
    place(root, 0, cursorY + sh / 2);
    cursorY += sh + Y_GAP * 2;
    maxX = Math.max(maxX, CANVAS_PAD_X + NODE_W); // updated below
  }

  for (const ln of nodes) {
    maxX = Math.max(maxX, ln.x + ln.width);
  }
  const height = cursorY;
  const width = maxX + CANVAS_PAD_X;
  return { nodes, edges, width, height };
}

// ---------- Waterfall layout (time-aligned, vertical list) ----------
function layoutWaterfall(roots: EnrichedSpan[], allSpans: EnrichedSpan[]): LayoutResult {
  // Flatten into depth-first order (which is roughly chronological for causal traces)
  const ordered: EnrichedSpan[] = [];
  const visited = new Set<string>();
  function dfs(n: EnrichedSpan) {
    if (visited.has(n.context.span_id)) return;
    visited.add(n.context.span_id);
    ordered.push(n);
    // Sort children by start time
    const sortedChildren = [...n.children].sort((a, b) => a.start_ms - b.start_ms);
    for (const c of sortedChildren) dfs(c);
  }
  roots.forEach(dfs);
  // Append any unreached spans
  for (const s of allSpans) {
    if (!visited.has(s.context.span_id)) ordered.push(s);
  }

  // Compute time range
  let minStart = Infinity;
  let maxEnd = -Infinity;
  for (const s of ordered) {
    if (s.start_ms < minStart) minStart = s.start_ms;
    if (s.end_ms > maxEnd) maxEnd = s.end_ms;
  }
  const totalDur = Math.max(1, maxEnd - minStart);

  // Layout parameters
  const ROW_H = NODE_H + 4;
  const TIME_AXIS_W = 80;
  const DURATION_BAR_W = 600; // px width for full duration
  const INDENT = 28;

  const nodes: LayoutNode[] = [];
  const edges: { from: LayoutNode; to: LayoutNode }[] = [];
  const lnById = new Map<string, LayoutNode>();

  ordered.forEach((s, i) => {
    const x = CANVAS_PAD_X + TIME_AXIS_W + s.depth * INDENT;
    const y = CANVAS_PAD_Y + i * ROW_H;
    const ln: LayoutNode = { span: s, x, y, width: NODE_W, height: NODE_H };
    nodes.push(ln);
    lnById.set(s.context.span_id, ln);
  });

  for (const ln of nodes) {
    if (ln.span.parent_id && lnById.has(ln.span.parent_id)) {
      edges.push({ from: lnById.get(ln.span.parent_id)!, to: ln });
    }
  }

  const width = CANVAS_PAD_X + TIME_AXIS_W + DURATION_BAR_W + 40 + CANVAS_PAD_X;
  const height = CANVAS_PAD_Y + ordered.length * ROW_H + CANVAS_PAD_Y;
  return { nodes, edges, width, height, minStart, totalDur, timeAxisW: TIME_AXIS_W, durationBarW: DURATION_BAR_W } as LayoutResult & {
    minStart: number;
    totalDur: number;
    timeAxisW: number;
    durationBarW: number;
  };
}

// ============================================================
// SEARCH
// ============================================================
function spanMatchesQuery(span: EnrichedSpan, q: string): boolean {
  if (!q) return false;
  const lower = q.toLowerCase();
  if (span.name.toLowerCase().includes(lower)) return true;
  if (span.shortLabel.toLowerCase().includes(lower)) return true;
  for (const [k, v] of Object.entries(span.attributes)) {
    if (k.toLowerCase().includes(lower)) return true;
    if (typeof v === "string" && v.toLowerCase().includes(lower)) return true;
    if (typeof v === "number" && String(v).includes(lower)) return true;
  }
  return false;
}

function hasErrorDescendant(n: EnrichedSpan): boolean {
  if (n.isError) return true;
  return n.children.some(hasErrorDescendant);
}

// ============================================================
// MAIN COMPONENT
// ============================================================
export function TraceGraph({
  spans,
  roots,
  selectedId,
  onSelect,
  currentTime,
  searchQuery,
  highlightErrorPath,
  viewMode = "tree",
  highlightedNodes,
  highlightedNodeColors,
}: TraceGraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [legendCollapsed, setLegendCollapsed] = useState(false);
  const panStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  const layout = useMemo(
    () => (viewMode === "tree" ? layoutTree(roots) : layoutWaterfall(roots, spans)),
    [roots, spans, viewMode]
  );
  const { nodes, edges, width, height } = layout;
  const waterfall = viewMode === "waterfall" ? (layout as any) : null;

  const allById = useMemo(() => {
    const m = new Map<string, EnrichedSpan>();
    spans.forEach((s) => m.set(s.context.span_id, s));
    return m;
  }, [spans]);

  const errorIds = useMemo(() => {
    const s = new Set<string>();
    spans.forEach((sp) => {
      if (sp.isError) s.add(sp.context.span_id);
    });
    return s;
  }, [spans]);

  const matchedIds = useMemo(() => {
    if (!searchQuery) return null;
    const s = new Set<string>();
    spans.forEach((sp) => {
      if (spanMatchesQuery(sp, searchQuery)) s.add(sp.context.span_id);
    });
    return s;
  }, [spans, searchQuery]);

  const livePhases = useMemo(() => {
    if (currentTime == null) return null;
    const m = new Map<string, TimelinePhase>();
    for (const sp of spans) m.set(sp.context.span_id, phaseAt(sp, currentTime));
    return m;
  }, [spans, currentTime]);

  const activeCount = useMemo(() => {
    if (currentTime == null) return 0;
    let n = 0;
    for (const sp of spans) {
      const p = phaseAt(sp, currentTime);
      if (p === "active" || p === "active_error") n++;
    }
    return n;
  }, [spans, currentTime]);

  // ---------- Pan & zoom ----------
  const onWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = -e.deltaY * 0.0015;
    setZoom((z) => Math.min(3, Math.max(0.25, z * (1 + delta))));
  }, []);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as Element;
    if (target.closest("[data-node-id]")) return;
    setIsPanning(true);
    panStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  }, [pan]);

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isPanning) return;
    setPan({
      x: panStart.current.panX + (e.clientX - panStart.current.x),
      y: panStart.current.panY + (e.clientY - panStart.current.y),
    });
  }, [isPanning]);

  const onMouseUp = useCallback(() => setIsPanning(false), []);
  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  // Fit-to-container logic — also re-runs when the container itself resizes
  // (e.g. when the user drags the divider between graph and detail panels)
  const fitToContainer = useCallback(() => {
    if (!containerRef.current || nodes.length === 0) return;
    const containerW = containerRef.current.clientWidth;
    const containerH = containerRef.current.clientHeight;
    const leftReserve = legendCollapsed ? 60 : 260;
    const rightReserve = 80;
    const topReserve = 30;
    const bottomReserve = 50;
    const usableW = containerW - leftReserve - rightReserve;
    const usableH = containerH - topReserve - bottomReserve;
    const fitW = usableW / width;
    const fitH = usableH / height;
    const z = Math.min(fitW, fitH, 2.5);
    const finalZ = Math.max(0.3, z);
    setZoom(finalZ);
    const renderedW = width * finalZ;
    const renderedH = height * finalZ;
    const panX = leftReserve + Math.max(0, (usableW - renderedW) / 2);
    const panY = topReserve + Math.max(0, (usableH - renderedH) / 2);
    setPan({ x: panX, y: panY });
  }, [nodes.length, width, height, legendCollapsed]);

  // Re-fit when layout changes
  useEffect(() => {
    fitToContainer();
  }, [fitToContainer, viewMode]);

  // Re-fit when container resizes (user drags the divider)
  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver(() => {
      fitToContainer();
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [fitToContainer]);

  // ---------- Node style helpers ----------
  // When scrubbing the timeline, nodes use DISTINCT PHASE COLORS so the user
  // can instantly see active (green) / completed (blue) / not-started (grey).
  // When not scrubbing, nodes use their CATEGORY color.
  function nodeFill(ln: LayoutNode): string {
    if (livePhases) {
      const phase = livePhases.get(ln.span.context.span_id) || "not_started";
      return PHASE_STYLE[phase].fill;
    }
    const cat = ln.span.category;
    return ln.span.isError ? ERROR_FILL : (CATEGORY_STYLE[cat]?.fill || CATEGORY_STYLE.other.fill);
  }
  function nodeText(ln: LayoutNode): string {
    if (livePhases) {
      const phase = livePhases.get(ln.span.context.span_id) || "not_started";
      return PHASE_STYLE[phase].text;
    }
    return ln.span.isError ? "#ffffff" : (CATEGORY_STYLE[ln.span.category]?.text || "#ffffff");
  }
  function nodeBorder(ln: LayoutNode): string {
    if (livePhases) {
      const phase = livePhases.get(ln.span.context.span_id) || "not_started";
      return PHASE_STYLE[phase].border;
    }
    if (ln.span.isError) return ERROR_BORDER;
    if (selectedId === ln.span.context.span_id) return "#fde047";
    if (matchedIds && matchedIds.has(ln.span.context.span_id)) return "#22d3ee";
    return CATEGORY_STYLE[ln.span.category]?.border || "#94a3b8";
  }
  function nodeBorderWidth(ln: LayoutNode): number {
    if (selectedId === ln.span.context.span_id) return 2.5;
    if (matchedIds && matchedIds.has(ln.span.context.span_id)) return 2;
    return 1.25;
  }
  const onPathToError = useCallback(
    (ln: LayoutNode) => highlightErrorPath && hasErrorDescendant(ln.span),
    [highlightErrorPath]
  );

  // ---------- Render ----------
  return (
    <div
      ref={containerRef}
      className="relative w-full h-full overflow-hidden bg-slate-50 dark:bg-slate-950"
      onWheel={onWheel}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseUp}
      style={{ cursor: isPanning ? "grabbing" : "default" }}
    >
      {/* Subtle dot grid background — light dots on light bg */}
      <div
        className="absolute inset-0 pointer-events-none opacity-100 dark:opacity-40"
        style={{
          backgroundImage: "radial-gradient(circle, #cbd5e1 1.2px, transparent 1.2px)",
          backgroundSize: "28px 28px",
          backgroundPosition: "0 0",
        }}
      />

      {/* Top-right controls — light theme */}
      <div className="absolute top-3 right-3 z-20 flex flex-col gap-1 bg-white/90 dark:bg-slate-900/80 backdrop-blur rounded-lg border border-slate-200 dark:border-slate-700 p-1 shadow-md">
        <button
          onClick={() => setZoom((z) => Math.min(3, z + 0.15))}
          className="h-7 w-7 flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-base font-light"
          title="Zoom in"
        >
          +
        </button>
        <div className="text-[9px] text-slate-500 dark:text-slate-400 text-center font-mono">{Math.round(zoom * 100)}%</div>
        <button
          onClick={() => setZoom((z) => Math.max(0.25, z - 0.15))}
          className="h-7 w-7 flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-base font-light"
          title="Zoom out"
        >
          −
        </button>
        <div className="h-px bg-slate-200 dark:bg-slate-700 my-0.5" />
        <button
          onClick={resetView}
          className="h-7 w-7 flex items-center justify-center rounded text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs"
          title="Fit / reset view"
        >
          ⤢
        </button>
      </div>

      {/* Legend (top-left) — light theme, collapsible */}
      <div
        className={`absolute top-3 left-3 z-20 bg-white/95 dark:bg-slate-900/90 backdrop-blur rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-mono shadow-md transition-all ${
          legendCollapsed ? "p-1.5 w-[44px]" : "p-3 w-[220px]"
        }`}
      >
        <button
          type="button"
          onClick={() => setLegendCollapsed((c) => !c)}
          className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white w-full text-left"
          title={legendCollapsed ? "Expand legend" : "Collapse legend"}
        >
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 transition-transform ${legendCollapsed ? "" : "rotate-90"}`}
          />
          {!legendCollapsed && (
            <span className="font-semibold text-[11px] tracking-wide uppercase">Legend</span>
          )}
        </button>
        {!legendCollapsed && (
          <>
            <div className="text-slate-500 dark:text-slate-400 font-semibold text-[10px] mt-2 mb-1.5 tracking-wide uppercase">Categories</div>
            <div className="space-y-1">
              {Object.entries(CATEGORY_STYLE).map(([k, v]) => {
                const count = spans.filter((s) => s.category === k).length;
                if (count === 0) return null;
                return (
                  <div key={k} className="flex items-center gap-2">
                    <span
                      className="inline-block h-3 w-3 rounded-sm shrink-0"
                      style={{ backgroundColor: v.fill, border: `1px solid ${v.border}` }}
                    />
                    <span className="text-slate-700 dark:text-slate-200 text-[11px] flex-1">{v.label}</span>
                    <span className="text-slate-400 dark:text-slate-500 text-[10px] font-semibold">{count}</span>
                  </div>
                );
              })}
            </div>
            {livePhases && (
              <div className="mt-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                <div className="text-slate-500 dark:text-slate-400 font-semibold text-[10px] mb-1.5 tracking-wide uppercase">Timeline phase</div>
                <div className="space-y-1">
                  <PhaseChip color="#10b981" label="active now" />
                  <PhaseChip color="#ef4444" label="active + error" />
                  <PhaseChip color="#bae6fd" label="completed" />
                  <PhaseChip color="#fecaca" label="completed (err)" />
                  <PhaseChip color="#e2e8f0" label="not yet started" />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Active count badge — light theme */}
      {livePhases && (
        <div className="absolute bottom-3 left-3 z-20 bg-white/95 dark:bg-slate-900/85 backdrop-blur rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-mono shadow-md">
          <span className="text-slate-500 dark:text-slate-400">active at t: </span>
          <span className="text-emerald-600 dark:text-emerald-400 font-bold">{activeCount}</span>
          <span className="text-slate-500 dark:text-slate-400"> / {spans.length}</span>
        </div>
      )}

      {/* SVG canvas */}
      <svg
        width={width * zoom}
        height={height * zoom}
        viewBox={`0 0 ${width} ${height}`}
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "0 0",
          transition: isPanning ? "none" : "transform 80ms ease-out",
        }}
        className="block relative z-10"
      >
        <defs>
          {/* Gradient definitions for nodes (per category) */}
          {Object.entries(CATEGORY_STYLE).map(([k, v]) => (
            <linearGradient key={`grad-${k}`} id={`grad-${k}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={v.fill} />
              <stop offset="100%" stopColor={v.fillDark} />
            </linearGradient>
          ))}
          <linearGradient id="grad-error" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={ERROR_FILL} />
            <stop offset="100%" stopColor={ERROR_FILL_DARK} />
          </linearGradient>
          {/* Soft drop shadow */}
          <filter id="node-shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur in="SourceAlpha" stdDeviation="1.2" />
            <feOffset dx="0" dy="1" result="offsetblur" />
            <feComponentTransfer>
              <feFuncA type="linear" slope="0.35" />
            </feComponentTransfer>
            <feMerge>
              <feMergeNode />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          {/* Arrow markers */}
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" />
          </marker>
          <marker id="arrow-err" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#ef4444" />
          </marker>
          <marker id="arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#10b981" />
          </marker>
        </defs>

        {/* Waterfall time axis */}
        {waterfall && (
          <g>
            {/* Vertical axis line */}
            <line
              x1={CANVAS_PAD_X + waterfall.timeAxisW}
              y1={CANVAS_PAD_Y - 10}
              x2={CANVAS_PAD_X + waterfall.timeAxisW}
              y2={height - CANVAS_PAD_Y}
              stroke="#1e293b"
              strokeWidth={1}
            />
            {/* Tick marks at 0%, 25%, 50%, 75%, 100% */}
            {[0, 0.25, 0.5, 0.75, 1].map((p) => {
              const x = CANVAS_PAD_X + waterfall.timeAxisW + p * waterfall.durationBarW;
              const tMs = p * waterfall.totalDur;
              return (
                <g key={`tick-${p}`}>
                  <line x1={x} y1={CANVAS_PAD_Y - 10} x2={x} y2={height - CANVAS_PAD_Y} stroke="#1e293b" strokeWidth={1} strokeDasharray="2 4" />
                  <text x={x} y={CANVAS_PAD_Y - 16} fill="#64748b" fontSize={10} fontFamily="monospace" textAnchor="middle">
                    {formatMs(tMs)}
                  </text>
                </g>
              );
            })}
          </g>
        )}

        {/* Edges */}
        {edges.map((e, i) => {
          const fromX = e.from.x + e.from.width;
          const fromY = e.from.y + e.from.height / 2;
          const toX = e.to.x;
          const toY = e.to.y + e.to.height / 2;
          // Smooth S-curve
          const dx = (toX - fromX) * 0.5;
          const d = `M ${fromX} ${fromY} C ${fromX + dx} ${fromY}, ${toX - dx} ${toY}, ${toX} ${toY}`;

          const isErrorEdge = e.from.span.isError || e.to.span.isError;
          const onErrPath = highlightErrorPath && (hasErrorDescendant(e.to.span) || hasErrorDescendant(e.from.span));

          let stroke = "#94a3b8"; // slate-400 — visible on both light and dark
          let strokeWidth = 1.5;
          let marker = "url(#arrow)";
          let dasharray: string | undefined;

          if (isErrorEdge) {
            stroke = "#ef4444";
            strokeWidth = 1.75;
            marker = "url(#arrow-err)";
            dasharray = "5 3";
          } else if (onErrPath) {
            stroke = "#f59e0b";
            strokeWidth = 1.5;
            dasharray = "3 3";
          }

          // Phase tinting — use visible colors on light background
          if (livePhases) {
            const toPhase = livePhases.get(e.to.span.context.span_id) || "not_started";
            const fromPhase = livePhases.get(e.from.span.context.span_id) || "not_started";
            if (toPhase === "active" || toPhase === "active_error") {
              stroke = toPhase === "active_error" ? "#ef4444" : "#10b981";
              strokeWidth = 2.5;
              marker = toPhase === "active_error" ? "url(#arrow-err)" : "url(#arrow-active)";
            } else if (toPhase === "completed" || toPhase === "completed_error") {
              stroke = toPhase === "completed_error" ? "#f87171" : "#7dd3fc";
              strokeWidth = 1.5;
            } else if (fromPhase === "not_started" && toPhase === "not_started") {
              stroke = "#cbd5e1"; // light grey — visible on light bg
              marker = "";
            }
          }

          return (
            <path
              key={`edge-${i}`}
              d={d}
              fill="none"
              stroke={stroke}
              strokeWidth={strokeWidth}
              strokeDasharray={dasharray}
              markerEnd={marker || undefined}
              opacity={0.9}
            />
          );
        })}

        {/* Nodes */}
        {nodes.map((ln) => {
          const id = ln.span.context.span_id;
          const isSelected = selectedId === id;
          const isMatched = matchedIds && matchedIds.has(id);
          const isHovered = hoveredId === id;
          const onErrPath = onPathToError(ln);
          const fill = nodeFill(ln);
          const border = nodeBorder(ln);
          const bw = nodeBorderWidth(ln);
          const cat = ln.span.category;
          const style = CATEGORY_STYLE[cat] || CATEGORY_STYLE.other;
          // Use nodeText() so text color adapts to phase (dark text on light phase colors)
          const label = nodeText(ln);
          const statusIcon = ln.span.isError ? "✕" : ln.span.status.status_code === "OK" ? "✓" : "";
          const statusColor = ln.span.isError ? "#fecaca" : ln.span.status.status_code === "OK" ? "#bbf7d0" : "#cbd5e1";
          const dur = formatMs(ln.span.duration_ms);
          const serviceName = (ln.span.resource.attributes["service.name"] as string) || "";
          const nameText = ln.span.shortLabel;
          const opName = (ln.span.attributes["gen_ai.operation.name"] as string) || "";
          // Richer secondary line: prefer opName · duration, fall back to span name · duration
          const secondaryParts: string[] = [];
          if (opName) secondaryParts.push(opName);
          else if (ln.span.name && ln.span.name !== nameText) secondaryParts.push(ln.span.name);
          secondaryParts.push(dur);
          const subLabel = secondaryParts.join(" · ");

          // Waterfall duration bar (rendered to the right of the node)
          let barX = 0;
          let barW = 0;
          if (waterfall) {
            const offsetMs = ln.span.start_ms - waterfall.minStart;
            barX = CANVAS_PAD_X + waterfall.timeAxisW + (offsetMs / waterfall.totalDur) * waterfall.durationBarW;
            barW = Math.max(2, (ln.span.duration_ms / waterfall.totalDur) * waterfall.durationBarW);
          }

          const opacity = matchedIds && !isMatched && !isSelected ? 0.32 : 1;
          const filter = isSelected || isHovered ? "url(#node-shadow)" : undefined;

          return (
            <g
              key={`node-${id}`}
              data-node-id={id}
              transform={`translate(${ln.x}, ${ln.y})`}
              onClick={(e) => {
                e.stopPropagation();
                // Toggle: if already selected, deselect (pass null)
                onSelect(selectedId === id ? "" : id);
              }}
              onMouseEnter={() => setHoveredId(id)}
              onMouseLeave={() => setHoveredId(null)}
              style={{ cursor: "pointer", opacity, filter }}
              className="transition-opacity"
            >
              {/* AI-highlighted node glow (from highlight_nodes tool) */}
              {highlightedNodes && highlightedNodes.has(id) && (() => {
                const glowColor = highlightedNodeColors?.get(id) || "#06b6d4";
                return (
                  <>
                    <rect
                      x={-6}
                      y={-6}
                      width={ln.width + 12}
                      height={ln.height + 12}
                      rx={11}
                      fill="none"
                      stroke={glowColor}
                      strokeWidth={2.5}
                      opacity={0.9}
                    >
                      <animate attributeName="opacity" values="0.9;0.3;0.9" dur="1.5s" repeatCount="indefinite" />
                    </rect>
                    <rect
                      x={-3}
                      y={-3}
                      width={ln.width + 6}
                      height={ln.height + 6}
                      rx={9}
                      fill="none"
                      stroke={glowColor}
                      strokeWidth={1}
                      opacity={0.5}
                    >
                      <animate attributeName="opacity" values="0.5;0.1;0.5" dur="1.5s" repeatCount="indefinite" />
                    </rect>
                  </>
                );
              })()}
              {/* Error path glow */}
              {onErrPath && (
                <rect
                  x={-4}
                  y={-4}
                  width={ln.width + 8}
                  height={ln.height + 8}
                  rx={10}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={1.25}
                  strokeDasharray="3 3"
                  opacity={0.6}
                />
              )}
              {/* Selection ring */}
              {isSelected && (
                <rect
                  x={-2}
                  y={-2}
                  width={ln.width + 4}
                  height={ln.height + 4}
                  rx={9}
                  fill="none"
                  stroke="#fde047"
                  strokeWidth={1.5}
                  opacity={0.7}
                />
              )}

              {/* Node body — use solid phase color when scrubbing timeline,
                  otherwise use category gradient */}
              <rect
                width={ln.width}
                height={ln.height}
                rx={7}
                fill={livePhases ? fill : (ln.span.isError ? "url(#grad-error)" : `url(#grad-${cat})`)}
                stroke={border}
                strokeWidth={bw}
              />

              {/* Left status stripe (4px wide colored bar on left edge) */}
              <rect
                x={0}
                y={0}
                width={4}
                height={ln.height}
                rx={2}
                fill={ln.span.isError ? "#fef2f2" : ln.span.status.status_code === "OK" ? "#dcfce7" : "rgba(255,255,255,0.25)"}
              />

              {/* Status icon — drawn bigger so it's visible at default zoom */}
              {statusIcon && (
                <g>
                  <circle
                    cx={18}
                    cy={ln.height / 2}
                    r={9}
                    fill={ln.span.isError ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.18)"}
                  />
                  <text
                    x={18}
                    y={ln.height / 2 + 1}
                    fontSize={13}
                    fill={statusColor}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    style={{ fontWeight: 800, fontFamily: "monospace" }}
                  >
                    {statusIcon}
                  </text>
                </g>
              )}

              {/* Primary label (name) */}
              <text
                x={statusIcon ? 34 : 14}
                y={ln.height / 2 - 8}
                fontSize={13}
                fill={label}
                textAnchor="start"
                dominantBaseline="middle"
                style={{ fontWeight: 600, fontFamily: "ui-monospace, 'Geist Mono', monospace" }}
              >
                {truncate(nameText, 26)}
              </text>

              {/* Secondary label (operation · duration) */}
              <text
                x={statusIcon ? 34 : 14}
                y={ln.height / 2 + 10}
                fontSize={10.5}
                fill={label}
                fillOpacity={0.75}
                textAnchor="start"
                dominantBaseline="middle"
                style={{ fontFamily: "ui-monospace, 'Geist Mono', monospace" }}
              >
                {truncate(subLabel, 32)}
              </text>

              {/* Error badge (top-right) — bigger and more visible */}
              {ln.span.isError && (
                <g>
                  <rect
                    x={ln.width - 44}
                    y={6}
                    width={36}
                    height={16}
                    rx={4}
                    fill="#fef2f2"
                    stroke="#fca5a5"
                    strokeWidth={0.75}
                  />
                  <text
                    x={ln.width - 26}
                    y={14}
                    fontSize={10}
                    fill="#991b1b"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    style={{ fontWeight: 800, fontFamily: "monospace" }}
                  >
                    ERR
                  </text>
                </g>
              )}

              {/* Waterfall duration bar (outside node, to the right) */}
              {waterfall && (
                <g>
                  {/* Background track */}
                  <rect
                    x={barX}
                    y={ln.height / 2 - 4}
                    width={Math.max(barW, 2)}
                    height={8}
                    rx={2}
                    fill={ln.span.isError ? "#ef4444" : style.border}
                    opacity={0.7}
                  />
                  {/* Active marker (if currently running) */}
                  {livePhases && (livePhases.get(id) === "active" || livePhases.get(id) === "active_error") && (
                    <circle
                      cx={barX + barW}
                      cy={ln.height / 2}
                      r={4}
                      fill={livePhases.get(id) === "active_error" ? "#ef4444" : "#34d399"}
                    >
                      <animate attributeName="opacity" values="1;0.3;1" dur="1s" repeatCount="indefinite" />
                    </circle>
                  )}
                </g>
              )}

              {/* Tooltip */}
              <title>{`${ln.span.name}\n${ln.span.shortLabel} · ${dur}\n${ln.span.status.status_code}${ln.span.status.description ? "\n" + ln.span.status.description : ""}`}</title>
            </g>
          );
        })}
      </svg>

      {nodes.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-slate-500 text-sm">
          No spans to display
        </div>
      )}
    </div>
  );
}

// ============================================================
// HELPERS
// ============================================================
function PhaseChip({ color, label, alpha = 1 }: { color: string; label: string; alpha?: number }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="inline-block h-3 w-3 rounded-sm shrink-0 border border-slate-300"
        style={{ backgroundColor: color, opacity: alpha }}
      />
      <span className="text-slate-600 dark:text-slate-300 text-[11px]">{label}</span>
    </div>
  );
}

function truncate(t: string, max: number): string {
  if (t.length <= max) return t;
  return t.slice(0, max - 1) + "…";
}

function hexAlpha(hex: string, alpha: number): string {
  const m = hex.match(/^#([0-9a-f]{6})$/i);
  if (!m) return hex;
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
