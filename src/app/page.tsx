"use client";

import { useCallback, useMemo, useState, useEffect, useRef } from "react";
import type { EnrichedSpan, TraceSpan } from "@/lib/trace-types";
import { enrichSpans, findRoots, computeTimelineRange, computeStats } from "@/lib/trace-parser";
import { TraceInput } from "@/components/trace/trace-input";
import { StatsBar } from "@/components/trace/stats-bar";
import { TraceGraph } from "@/components/trace/trace-graph";
import { SpanDetail } from "@/components/trace/span-detail";
import { TimelineSlider } from "@/components/trace/timeline-slider";
import { ChatPanel } from "@/components/trace/chat-panel";
import type { SchemaComprehension } from "@/lib/llm/comprehension";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { Button } from "@/components/ui/button";
import { Bot, PanelRightOpen, PanelLeftOpen } from "lucide-react";

export interface HighlightArtifact {
  id: string;
  title: string;
  nodeIds: string[];
  color: string;
  active: boolean;
}

export default function Home() {
  const [spans, setSpans] = useState<EnrichedSpan[]>([]);
  const [rawSpans, setRawSpans] = useState<TraceSpan[]>([]);
  const [filename, setFilename] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightErrorPath, setHighlightErrorPath] = useState(true);
  const [viewMode, setViewMode] = useState<"tree" | "waterfall">("tree");
  const [comprehension, setComprehension] = useState<SchemaComprehension | null>(null);
  const [chatCollapsed, setChatCollapsed] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("trace-chat-collapsed") === "true";
  });
  const [detailCollapsed, setDetailCollapsed] = useState(false);
  const [highlightArtifacts, setHighlightArtifacts] = useState<HighlightArtifact[]>([]);

  useEffect(() => { localStorage.setItem("trace-chat-collapsed", String(chatCollapsed)); }, [chatCollapsed]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selectedId) {
        setSelectedId(null);
        setDetailCollapsed(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedId]);

  const onLoad = useCallback((newRawSpans: TraceSpan[], name: string) => {
    const enriched = enrichSpans(newRawSpans);
    setSpans(enriched);
    setRawSpans(newRawSpans);
    setFilename(name);
    setSelectedId(null);
    setCurrentTime(null);
    setSearchQuery("");
    setComprehension(null);
    setDetailCollapsed(false);
    setHighlightArtifacts([]);
  }, []);

  const roots = useMemo(() => findRoots(spans), [spans]);
  const range = useMemo(() => computeTimelineRange(spans), [spans]);
  const stats = useMemo(() => computeStats(spans), [spans]);
  const selectedSpan = useMemo(() => {
    if (!selectedId) return null;
    return spans.find((s) => s.context.span_id === selectedId) || null;
  }, [spans, selectedId]);

  const matchCount = useMemo(() => {
    if (!searchQuery.trim()) return 0;
    const q = searchQuery.toLowerCase();
    let n = 0;
    for (const s of spans) {
      if (s.name.toLowerCase().includes(q) || s.shortLabel.toLowerCase().includes(q) ||
        Object.entries(s.attributes).some(([k, v]) => k.toLowerCase().includes(q) || (typeof v === "string" && v.toLowerCase().includes(q)) || (typeof v === "number" && String(v).includes(q)))) n++;
    }
    return n;
  }, [spans, searchQuery]);

  // Handle node selection — does NOT reset graph zoom/pan
  const handleSelectNode = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) setDetailCollapsed(false);
    else setDetailCollapsed(true);
  }, []);

  const handleDeselectAndCollapse = useCallback(() => {
    setSelectedId(null);
    setDetailCollapsed(true);
  }, []);

  const activeHighlightedNodes = useMemo(() => {
    const s = new Set<string>();
    for (const artifact of highlightArtifacts) {
      if (artifact.active) artifact.nodeIds.forEach(id => s.add(id));
    }
    return s;
  }, [highlightArtifacts]);

  const highlightedNodeColors = useMemo(() => {
    const m = new Map<string, string>();
    for (const artifact of highlightArtifacts) {
      if (artifact.active) {
        for (const nodeId of artifact.nodeIds) {
          if (!m.has(nodeId)) m.set(nodeId, artifact.color);
        }
      }
    }
    return m;
  }, [highlightArtifacts]);

  const handleAddHighlightArtifacts = useCallback((artifacts: HighlightArtifact[]) => {
    setHighlightArtifacts(prev => [...prev, ...artifacts]);
  }, []);

  const handleToggleArtifact = useCallback((artifactId: string) => {
    setHighlightArtifacts(prev => prev.map(a => a.id === artifactId ? { ...a, active: !a.active } : a));
  }, []);

  const handleRemoveArtifact = useCallback((artifactId: string) => {
    setHighlightArtifacts(prev => prev.filter(a => a.id !== artifactId));
  }, []);

  return (
    <div className="h-screen flex flex-col bg-background text-foreground overflow-hidden">
      <TraceInput onLoad={onLoad} spanCount={spans.length} filename={filename} />
      {spans.length > 0 && (
        <>
          <StatsBar spans={spans} stats={stats} searchQuery={searchQuery} onSearchChange={setSearchQuery}
            highlightErrorPath={highlightErrorPath} onHighlightErrorPathChange={setHighlightErrorPath}
            matchCount={matchCount} viewMode={viewMode} onViewModeChange={setViewMode} />

          {/* Resizable panel group — NO key prop (prevents remount/graph zoom reset).
              All panels are always rendered; collapsed panels get size=0 + minSize=0.
              This preserves graph zoom/pan state AND keeps dividers slidable. */}
          <ResizablePanelGroup direction="horizontal" className="flex-1 flex min-h-0" autoSaveId="trace-layout">
            {/* Graph panel — always visible, never remounted */}
            <ResizablePanel id="graph" defaultSize={40} minSize={25} order={1}>
              <div className="h-full flex flex-col min-w-0">
                <div className="flex-1 min-h-0">
                  <TraceGraph spans={spans} roots={roots} selectedId={selectedId}
                    onSelect={(id) => handleSelectNode(id || null)}
                    currentTime={currentTime} searchQuery={searchQuery} highlightErrorPath={highlightErrorPath} viewMode={viewMode}
                    highlightedNodes={activeHighlightedNodes}
                    highlightedNodeColors={highlightedNodeColors} />
                </div>
                <TimelineSlider spans={spans} range={range} currentTime={currentTime} onTimeChange={setCurrentTime} />
              </div>
            </ResizablePanel>

            {/* Detail panel — collapses to size 0, divider stays but becomes non-interactive */}
            <ResizableHandle withHandle className={detailCollapsed ? "pointer-events-none opacity-0 w-0" : "bg-border hover:bg-primary/30 transition-colors"} />
            <ResizablePanel id="detail" defaultSize={30} minSize={detailCollapsed ? 0 : 15} maxSize={60} collapsible={true} collapsedSize={0} onCollapse={() => setDetailCollapsed(true)} onExpand={() => setDetailCollapsed(false)} order={2} style={detailCollapsed ? { display: "none" } : undefined}>
              <aside className="h-full border-l border-border bg-card/30 flex flex-col min-h-0 min-w-0 overflow-hidden relative">
                <SpanDetail span={selectedSpan} allSpans={spans} onSelectSpan={handleSelectNode} onDeselect={handleDeselectAndCollapse} />
                {chatCollapsed && (
                  <Button variant="default" size="sm" className="absolute bottom-3 right-3 h-8 px-3 shadow-lg z-30" onClick={() => setChatCollapsed(false)} title="Open AI Copilot">
                    <Bot className="h-3.5 w-3.5 mr-1" />AI Copilot<PanelRightOpen className="h-3 w-3 ml-1" />
                  </Button>
                )}
              </aside>
            </ResizablePanel>

            {/* Floating reopen button when detail is collapsed */}
            {detailCollapsed && (
              <div className="shrink-0 w-[40px] border-l border-border bg-card/30 flex flex-col items-center justify-end p-2 gap-2">
                <Button variant="outline" size="sm" className="h-8 w-8 p-0 shadow-md" onClick={() => setDetailCollapsed(false)} title="Show detail panel">
                  <PanelLeftOpen className="h-3.5 w-3.5" />
                </Button>
                {chatCollapsed && (
                  <Button variant="default" size="sm" className="h-8 w-8 p-0 shadow-lg" onClick={() => setChatCollapsed(false)} title="Open AI Copilot">
                    <Bot className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            )}

            {/* Chat panel — collapses to size 0 */}
            {!chatCollapsed && (
              <>
                <ResizableHandle withHandle className="bg-border hover:bg-primary/30 transition-colors" />
                <ResizablePanel id="chat" defaultSize={30} minSize={20} maxSize={50} order={3}>
                  <aside className="h-full border-l border-border flex flex-col min-h-0 min-w-0 overflow-hidden">
                    <div className="flex-1 min-h-0">
                      <ChatPanel spans={spans} rawSpans={rawSpans} selectedSpanId={selectedId}
                        comprehension={comprehension} onComprehensionChange={setComprehension}
                        onCollapse={() => setChatCollapsed(true)}
                        onAddHighlightArtifacts={handleAddHighlightArtifacts}
                        onToggleArtifact={handleToggleArtifact}
                        onRemoveArtifact={handleRemoveArtifact}
                        highlightArtifacts={highlightArtifacts} />
                    </div>
                  </aside>
                </ResizablePanel>
              </>
            )}

            {/* Floating reopen button when chat is collapsed */}
            {chatCollapsed && !detailCollapsed && (
              <Button variant="default" size="sm" className="shrink-0 m-3 h-8 px-3 shadow-lg" onClick={() => setChatCollapsed(false)} title="Open AI Copilot">
                <Bot className="h-3.5 w-3.5 mr-1" />AI Copilot<PanelRightOpen className="h-3 w-3 ml-1" />
              </Button>
            )}
          </ResizablePanelGroup>
        </>
      )}
      {spans.length === 0 && (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-md text-center">
            <div className="text-5xl mb-4">🔬</div>
            <h2 className="text-xl font-semibold mb-2">Trace Inspector</h2>
            <p className="text-sm text-muted-foreground mb-4">
              Visualize OpenTelemetry / OpenLLMetry traces as interactive graphs with an AI copilot for causal analysis.
            </p>
            <div className="grid grid-cols-2 gap-2 text-left text-xs text-muted-foreground mt-6">
              <Feature>Tree graph with color-coded node categories</Feature>
              <Feature>Click any node to inspect full content</Feature>
              <Feature>Recursive JSON viewer (any depth)</Feature>
              <Feature>Timeline slider with play/pause animation</Feature>
              <Feature>BYOK LLM agent (OpenAI/Anthropic/LiteLLM)</Feature>
              <Feature>AI copilot with error backtracking skills</Feature>
              <Feature>Conversation forking (chat tree)</Feature>
              <Feature>Schema comprehension for large traces</Feature>
              <Feature>Slash commands (configurable)</Feature>
              <Feature>AI highlight artifacts (toggle glow)</Feature>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Feature({ children }: { children: React.ReactNode }) {
  return <div className="flex items-start gap-1.5"><span className="text-emerald-500 mt-0.5">✓</span><span>{children}</span></div>;
}
