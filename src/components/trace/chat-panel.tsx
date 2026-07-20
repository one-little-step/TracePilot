"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Send, Loader2, Sparkles, GitBranch, Brain, AlertCircle, Copy, Check,
  User, Bot, Wrench, PanelRightClose, Plus, MessageSquare, PanelLeftClose,
  PanelLeftOpen, Square, Zap, TrendingUp, Trash2, Pencil, X, Terminal,
} from "lucide-react";
import type { EnrichedSpan, TraceSpan } from "@/lib/trace-types";
import type { SchemaComprehension } from "@/lib/llm/comprehension";
import { MarkdownRenderer } from "./markdown-renderer";
import { SlashCommandManager } from "./slash-command-manager";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolLog?: Array<{ role: string; content: string; tool_calls?: unknown; tool_results?: unknown }>;
  liveToolCalls?: Array<{ name: string; args?: string; result?: string; success?: boolean }>;
  streaming?: boolean;
  parentId: string | null;
  ts: number;
  error?: boolean;
  hitLimit?: boolean;
  title?: string;
}

interface HighlightArtifact {
  id: string;
  title: string;
  nodeIds: string[];
  color: string;
  active: boolean;
}

interface ChatPanelProps {
  spans: EnrichedSpan[];
  rawSpans: TraceSpan[];
  selectedSpanId: string | null;
  comprehension: SchemaComprehension | null;
  onComprehensionChange: (c: SchemaComprehension | null) => void;
  onCollapse?: () => void;
  /** Called when AI creates highlight artifacts */
  onAddHighlightArtifacts?: (artifacts: HighlightArtifact[]) => void;
  /** Toggle a specific artifact on/off */
  onToggleArtifact?: (artifactId: string) => void;
  /** Remove an artifact entirely */
  onRemoveArtifact?: (artifactId: string) => void;
  /** Current artifacts (for rendering in chat) */
  highlightArtifacts?: HighlightArtifact[];
}

const STORAGE_KEY_MSGS = "trace-chat-messages";
const STORAGE_KEY_ACTIVE = "trace-chat-active-id";
const STORAGE_KEY_MAX_ITER = "trace-chat-max-iter";
const STORAGE_KEY_SIDEBAR = "trace-chat-sidebar-open";

function genId(): string { return Math.random().toString(36).slice(2) + Date.now().toString(36); }

function stripMarkdown(s: string): string {
  return s.replace(/^#+\s*/gm, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "").replace(/^\s*\d+\.\s+/gm, "").replace(/^>\s*/gm, "").replace(/\n+/g, " ").trim();
}

export function ChatPanel({ spans, rawSpans, selectedSpanId, comprehension, onComprehensionChange, onCollapse, onAddHighlightArtifacts, onToggleArtifact, onRemoveArtifact, highlightArtifacts }: ChatPanelProps) {
  const [messages, setMessages] = useState<Record<string, ChatMessage>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [testMode, setTestMode] = useState(false);
  const [comprehending, setComprehending] = useState(false);
  const [comprehendProgress, setComprehendProgress] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  // Slash commands
  const [slashCommands, setSlashCommands] = useState<Array<{ id: string; command: string; description: string; instruction: string; icon?: string }>>([]);
  const [slashMenuOpen, setSlashMenuOpen] = useState(false);
  const [slashFilter, setSlashFilter] = useState("");
  const [slashMgrOpen, setSlashMgrOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(() => { if (typeof window === "undefined") return true; return localStorage.getItem(STORAGE_KEY_SIDEBAR) !== "false"; });
  const [maxIterations, setMaxIterations] = useState(() => { if (typeof window === "undefined") return 8; const s = localStorage.getItem(STORAGE_KEY_MAX_ITER); return s ? Number(s) : 8; });
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  useEffect(() => { localStorage.setItem(STORAGE_KEY_SIDEBAR, String(sidebarOpen)); }, [sidebarOpen]);
  useEffect(() => { localStorage.setItem(STORAGE_KEY_MAX_ITER, String(maxIterations)); }, [maxIterations]);

  useEffect(() => {
    try {
      const savedMsgs = localStorage.getItem(STORAGE_KEY_MSGS);
      const savedActive = localStorage.getItem(STORAGE_KEY_ACTIVE);
      if (savedMsgs) { const p = JSON.parse(savedMsgs) as Record<string, ChatMessage>; setMessages(p); if (savedActive && p[savedActive]) setActiveId(savedActive); else { const r = Object.values(p).find((m) => m.parentId === null); if (r) setActiveId(r.id); } }
    } catch {}
  }, []);
  useEffect(() => { if (Object.keys(messages).length > 0) { try { localStorage.setItem(STORAGE_KEY_MSGS, JSON.stringify(messages)); } catch {} } }, [messages]);
  useEffect(() => { if (activeId) localStorage.setItem(STORAGE_KEY_ACTIVE, activeId); }, [activeId]);

  // Fetch slash commands on mount
  useEffect(() => {
    fetch("/api/llm/slash-commands").then(r => r.json()).then(data => {
      if (data.commands) setSlashCommands(data.commands);
    }).catch(() => {});
  }, []);

  const conversationPath: ChatMessage[] = [];
  if (activeId) { let cur: ChatMessage | undefined = messages[activeId]; while (cur) { conversationPath.unshift(cur); cur = cur.parentId ? messages[cur.parentId] : undefined; } }

  const lastContentLen = conversationPath.length > 0 ? conversationPath[conversationPath.length - 1].content.length : 0;
  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; }, [conversationPath.length, loading, lastContentLen]);

  const rootMessages = Object.values(messages).filter((m) => m.parentId === null && m.role === "user").sort((a, b) => b.ts - a.ts);
  const activeRootId = (() => { if (!activeId) return null; let cur: ChatMessage | undefined = messages[activeId]; while (cur) { if (cur.parentId === null) return cur.id; cur = cur.parentId ? messages[cur.parentId] : undefined; } return null; })();
  const getChildren = useCallback((msgId: string | null): ChatMessage[] => Object.values(messages).filter((m) => m.parentId === msgId).sort((a, b) => a.ts - b.ts), [messages]);

  const startNewChat = useCallback(() => { setActiveId(null); setInput(""); toast({ title: "New chat started" }); }, [toast]);

  const sendMessage = useCallback(async (content: string, parentId: string | null, options?: { forceAnswer?: boolean; maxIter?: number; slashCommandInstruction?: string }) => {
    if (!content.trim()) return;
    setLoading(true);
    const ac = new AbortController(); abortRef.current = ac;
    const userMsg: ChatMessage = { id: genId(), role: "user", content: content.trim(), parentId, ts: Date.now() };
    setMessages((prev) => ({ ...prev, [userMsg.id]: userMsg })); setActiveId(userMsg.id); setInput("");
    const assistantMsgId = genId();
    setMessages((prev) => ({ ...prev, [assistantMsgId]: { id: assistantMsgId, role: "assistant", content: "", parentId: userMsg.id, ts: Date.now(), streaming: true, liveToolCalls: [] } }));
    setActiveId(assistantMsgId);
    try {
      const history: Array<{ role: string; content: string }> = [];
      let cur: ChatMessage | undefined = userMsg; const path: ChatMessage[] = [];
      while (cur) { path.unshift(cur); cur = cur.parentId ? messages[cur.parentId] : undefined; }
      for (const m of path) history.push({ role: m.role, content: m.content });
      const res = await fetch(testMode ? "/api/llm/chat-test" : "/api/llm/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, traceSpans: rawSpans, selectedSpanId, comprehension, stream: true, maxIterations: options?.maxIter ?? maxIterations, forceAnswer: options?.forceAnswer, slashCommandInstruction: options?.slashCommandInstruction }),
        signal: ac.signal,
      });
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `Chat failed (${res.status})`); }
      const reader = res.body?.getReader(); if (!reader) throw new Error("No response body");
      const decoder = new TextDecoder(); let buffer = ""; let fullContent = "";
      let toolLog: Array<{ role: string; content: string; tool_calls?: unknown; tool_results?: unknown }> = [];
      const liveToolCalls: Array<{ name: string; args?: string; result?: string; success?: boolean }> = [];
      let hitLimit = false;
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n"); buffer = events.pop() || "";
        for (const event of events) {
          const lines = event.trim().split("\n"); let eventType = ""; let dataStr = "";
          for (const line of lines) { if (line.startsWith("event:")) eventType = line.slice(6).trim(); else if (line.startsWith("data:")) dataStr = line.slice(5).trim(); }
          if (!eventType || !dataStr) continue;
          let data: unknown; try { data = JSON.parse(dataStr); } catch { continue; }
          if (eventType === "tool_calls") { const tools = (data as { tools: Array<{ name: string; args: string }> }).tools; for (const t of tools) liveToolCalls.push({ name: t.name, args: t.args }); setMessages((prev) => ({ ...prev, [assistantMsgId]: { ...prev[assistantMsgId], liveToolCalls: [...liveToolCalls] } })); }
          else if (eventType === "tool_result") {
            const r = data as { name: string; success: boolean; output: string; highlightNodes?: string[]; artifact?: { type: string; title: string; color: string; nodeIds: string[]; nodeCount: number } };
            const idx = liveToolCalls.findIndex((t) => t.name === r.name && !t.result);
            if (idx >= 0) liveToolCalls[idx] = { ...liveToolCalls[idx], result: r.output, success: r.success };
            setMessages((prev) => ({ ...prev, [assistantMsgId]: { ...prev[assistantMsgId], liveToolCalls: [...liveToolCalls] } }));
            // If the tool returned a highlight artifact, create it
            if (r.artifact && r.artifact.type === "highlight_artifact" && onAddHighlightArtifacts) {
              const newArtifact: HighlightArtifact = {
                id: Math.random().toString(36).slice(2) + Date.now().toString(36),
                title: r.artifact.title,
                nodeIds: r.artifact.nodeIds,
                color: r.artifact.color,
                active: true, // start active so user immediately sees the glow
              };
              onAddHighlightArtifacts([newArtifact]);
            }
          }
          else if (eventType === "token") { fullContent += data as string; setMessages((prev) => ({ ...prev, [assistantMsgId]: { ...prev[assistantMsgId], content: fullContent } })); }
          else if (eventType === "stream_end") { const e = data as { content: string; log: typeof toolLog }; fullContent = e.content || fullContent; toolLog = e.log || []; }
          else if (eventType === "limit_reached") { hitLimit = true; const l = data as { log: typeof toolLog }; toolLog = l.log || []; setMessages((prev) => ({ ...prev, [assistantMsgId]: { ...prev[assistantMsgId], content: fullContent, toolLog, liveToolCalls: undefined, streaming: false, hitLimit: true } })); }
          else if (eventType === "aborted") { setMessages((prev) => ({ ...prev, [assistantMsgId]: { ...prev[assistantMsgId], content: fullContent + "\n\n*(interrupted by user)*", toolLog, liveToolCalls: undefined, streaming: false } })); setLoading(false); return; }
          else if (eventType === "error") { throw new Error((data as { message: string }).message); }
        }
      }
      setMessages((prev) => ({ ...prev, [assistantMsgId]: { ...prev[assistantMsgId], content: fullContent || "(no response)", toolLog, liveToolCalls: undefined, streaming: false, hitLimit: hitLimit || undefined, error: fullContent.toLowerCase().startsWith("error") || false } }));
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      const em = (e as Error).message;
      setMessages((prev) => ({ ...prev, [assistantMsgId]: { ...prev[assistantMsgId], content: `Error: ${em}`, streaming: false, error: true, liveToolCalls: undefined } }));
    } finally { setLoading(false); abortRef.current = null; }
  }, [messages, rawSpans, selectedSpanId, comprehension, testMode, maxIterations]);

  const stopAgent = useCallback(() => { if (abortRef.current) { abortRef.current.abort(); toast({ title: "Agent stopped" }); } }, [toast]);

  const comprehend = useCallback(async () => {
    if (rawSpans.length === 0) { toast({ title: "No trace loaded", variant: "destructive" }); return; }
    setComprehending(true); setComprehendProgress("Starting...");
    try {
      const res = await fetch("/api/llm/comprehend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ traceSpans: rawSpans }) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error || "Failed"); }
      const data = await res.json(); onComprehensionChange(data.comprehension); toast({ title: "Schema comprehended" });
    } catch (e) { toast({ title: "Comprehension failed", description: (e as Error).message, variant: "destructive" }); }
    finally { setComprehending(false); setComprehendProgress(""); }
  }, [rawSpans, onComprehensionChange, toast]);

  // Fork from a message: keep activeId = the forked-from message itself.
  // The next message the user sends will have parentId = this message,
  // creating a proper branch. The conversation path (root → this msg) stays
  // visible, including the assistant response.
  const forkFrom = useCallback((msgId: string) => {
    const msg = messages[msgId];
    if (!msg) return;
    setActiveId(msgId); // keep the forked-from message as active
    setInput("");
    toast({ title: "Forked from here", description: "Next message will branch from this point" });
  }, [messages, toast]);

  const deleteConversation = useCallback((msgId: string) => {
    const msg = messages[msgId]; if (!msg) return;
    const toDelete = new Set<string>(); const queue = [msgId];
    while (queue.length > 0) { const id = queue.shift()!; if (toDelete.has(id)) continue; toDelete.add(id); for (const m of Object.values(messages)) if (m.parentId === id) queue.push(m.id); }
    setMessages((prev) => { const next = { ...prev }; for (const id of toDelete) delete next[id]; return next; });
    if (toDelete.has(activeId || "")) setActiveId(msg.parentId);
    toast({ title: "Conversation deleted", description: `${toDelete.size} message(s) removed` });
  }, [messages, activeId, toast]);

  const startRename = useCallback((msgId: string) => { const msg = messages[msgId]; if (!msg) return; setRenamingId(msgId); setRenameValue(msg.title || stripMarkdown(msg.content).slice(0, 60) || ""); }, [messages]);
  const confirmRename = useCallback(() => { if (!renamingId) return; const t = renameValue.trim(); setMessages((prev) => ({ ...prev, [renamingId]: { ...prev[renamingId], title: t || undefined } })); setRenamingId(null); setRenameValue(""); if (t) toast({ title: "Renamed", description: t }); }, [renamingId, renameValue, toast]);
  const cancelRename = useCallback(() => { setRenamingId(null); setRenameValue(""); }, []);

  const renderConversationItem = (rootMsg: ChatMessage) => {
    const isActiveConv = activeRootId === rootMsg.id;
    const forks = findForks(rootMsg, messages);
    const title = rootMsg.title || stripMarkdown(rootMsg.content).slice(0, 36) || "(empty)";
    const isRenaming = renamingId === rootMsg.id;
    const isDeleteConfirm = deleteConfirmId === rootMsg.id;
    return (
      <div key={rootMsg.id} className="min-w-0 group">
        {isRenaming ? (
          <div className="flex items-center gap-1 px-1.5 py-1">
            <input type="text" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmRename(); } else if (e.key === "Escape") { e.preventDefault(); cancelRename(); } }} autoFocus className="flex-1 min-w-0 text-[11px] px-1.5 py-0.5 rounded border border-primary bg-background text-foreground focus:outline-none" />
            <button onClick={confirmRename} className="shrink-0 p-0.5 rounded hover:bg-emerald-100 text-emerald-600" title="Confirm"><Check className="h-3 w-3" /></button>
            <button onClick={cancelRename} className="shrink-0 p-0.5 rounded hover:bg-muted text-muted-foreground" title="Cancel"><X className="h-3 w-3" /></button>
          </div>
        ) : isDeleteConfirm ? (
          <div className="flex items-center gap-1 px-1.5 py-1 bg-red-50 dark:bg-red-950/30 rounded-md border border-red-200 dark:border-red-800">
            <span className="text-[10px] text-red-700 dark:text-red-400 flex-1 truncate">Delete?</span>
            <button onClick={() => { deleteConversation(rootMsg.id); setDeleteConfirmId(null); }} className="shrink-0 p-0.5 rounded hover:bg-red-200 text-red-600" title="Confirm"><Check className="h-3 w-3" /></button>
            <button onClick={() => setDeleteConfirmId(null)} className="shrink-0 p-0.5 rounded hover:bg-red-200 text-red-600" title="Cancel"><X className="h-3 w-3" /></button>
          </div>
        ) : (
          <div className={`relative group/convo w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[11px] text-left transition-colors min-w-0 cursor-pointer ${isActiveConv ? "bg-primary/15 text-primary font-medium" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"}`}
            onClick={() => setActiveId(getLastInBranch(rootMsg, messages, activeId))} title={title}>
            <MessageSquare className="h-3 w-3 shrink-0 mt-0.5" />
            <span className="flex-1 min-w-0 pr-1 leading-tight text-[11px]" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" as const, overflow: "hidden" }}>{title}</span>
            {forks.length > 0 && <GitBranch className="h-2.5 w-2.5 shrink-0 text-amber-500" />}
            <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 group-hover/convo:opacity-100 transition-opacity bg-inherit pl-1">
              <button onClick={(e) => { e.stopPropagation(); startRename(rootMsg.id); }} className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground" title="Rename"><Pencil className="h-2.5 w-2.5" /></button>
              <button onClick={(e) => { e.stopPropagation(); setDeleteConfirmId(rootMsg.id); }} className="p-0.5 rounded hover:bg-red-100 text-muted-foreground hover:text-red-600" title="Delete"><Trash2 className="h-2.5 w-2.5" /></button>
            </div>
          </div>
        )}
        {isActiveConv && forks.length > 0 && !isRenaming && !isDeleteConfirm && (
          <div className="ml-3 mt-0.5 border-l border-border/40 pl-1.5 space-y-0.5">
            {forks.map((fork) => { const branches = getChildren(fork.id); if (branches.length <= 1) return null; return branches.map((branch) => {
              const bp = stripMarkdown(branch.content).slice(0, 28) || "(branch)";
              const isActiveBranch = isOnPath(branch, activeId, messages);
              return (
                <div key={branch.id} className="group/branch relative">
                  <button onClick={() => setActiveId(getLastInBranch(branch, messages, activeId))} className={`w-full flex items-center gap-1 px-1.5 py-1 rounded text-[10px] text-left transition-colors min-w-0 ${isActiveBranch ? "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 font-medium" : "text-muted-foreground hover:bg-muted/40"}`} title={bp}>
                    <GitBranch className="h-2.5 w-2.5 shrink-0" /><span className="truncate flex-1 min-w-0">{bp}</span>
                  </button>
                  <button onClick={(e) => { e.stopPropagation(); deleteConversation(branch.id); }} className="absolute right-0.5 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-red-100 text-muted-foreground hover:text-red-600 opacity-0 group-hover/branch:opacity-100 transition-opacity" title="Delete branch"><Trash2 className="h-2.5 w-2.5" /></button>
                </div>
              );
            }); })}
          </div>
        )}
      </div>
    );
  };

  const renderMessage = (msg: ChatMessage) => {
    const isUser = msg.role === "user";
    const hasToolLog = msg.toolLog && msg.toolLog.length > 1;
    return (
      <div key={msg.id} className={`flex gap-2 ${isUser ? "flex-row-reverse" : ""}`}>
        <div className={`shrink-0 h-6 w-6 rounded-full flex items-center justify-center ${isUser ? "bg-primary text-primary-foreground" : msg.error ? "bg-red-500 text-white" : "bg-muted text-muted-foreground"}`}>
          {isUser ? <User className="h-3 w-3" /> : msg.error ? <AlertCircle className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
        </div>
        <div className={`flex-1 min-w-0 ${isUser ? "items-end" : ""}`}>
          {msg.liveToolCalls && msg.liveToolCalls.length > 0 && (
            <div className="mb-1 space-y-0.5">
              {msg.liveToolCalls.map((tc, i) => (
                <div key={i} className={`text-[10px] px-2 py-0.5 rounded border flex items-center gap-1 ${tc.result ? tc.success ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400" : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-400" : "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400"}`}>
                  <Wrench className="h-2.5 w-2.5 shrink-0" /><span className="font-mono">{tc.result ? (tc.success ? "✓" : "✕") : "⏳"} {tc.name}</span>
                  {tc.args && <span className="truncate opacity-70">({tc.args.slice(0, 50)})</span>}
                </div>
              ))}
            </div>
          )}
          <div className={`inline-block max-w-full rounded-lg px-3 py-2 text-xs ${isUser ? "bg-primary text-primary-foreground" : msg.error ? "bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800" : "bg-muted/60 text-foreground"}`}>
            {isUser ? <div className="whitespace-pre-wrap break-words" style={{ overflowWrap: "anywhere" }}>{msg.content}</div>
            : msg.error ? <div className="whitespace-pre-wrap break-words font-mono text-[11px]" style={{ overflowWrap: "anywhere" }}>{msg.content}</div>
            : msg.content ? <MarkdownRenderer content={msg.content} />
            : <span className="text-muted-foreground italic">{msg.streaming ? "thinking..." : "(empty)"}</span>}
            {msg.streaming && msg.content && <span className="inline-block w-1.5 h-3 bg-primary ml-0.5 animate-pulse align-middle" />}
          </div>
          {msg.hitLimit && (
            <div className="mt-1.5 p-2 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-[11px]">
              <div className="flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium mb-1.5"><TrendingUp className="h-3 w-3" />Tool-call limit reached ({maxIterations})</div>
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" className="h-6 text-[10px] border-amber-300" onClick={() => { const nm = maxIterations + 4; setMaxIterations(nm); const pu = msg.parentId ? messages[msg.parentId] : null; if (pu) { setMessages((prev) => { const n = { ...prev }; delete n[msg.id]; return n; }); sendMessage(pu.content, pu.parentId, { maxIter: nm }); } }}><TrendingUp className="h-2.5 w-2.5 mr-1" />Increase limit (+4)</Button>
                <Button size="sm" variant="default" className="h-6 text-[10px]" onClick={() => { const pu = msg.parentId ? messages[msg.parentId] : null; if (pu) { setMessages((prev) => { const n = { ...prev }; delete n[msg.id]; return n; }); sendMessage(pu.content, pu.parentId, { forceAnswer: true }); } }}><Zap className="h-2.5 w-2.5 mr-1" />Answer now</Button>
              </div>
            </div>
          )}
          {hasToolLog && !msg.streaming && !msg.hitLimit && (
            <details className="mt-1 text-[10px] text-muted-foreground">
              <summary className="cursor-pointer hover:text-foreground flex items-center gap-1"><Wrench className="h-2.5 w-2.5" />{msg.toolLog!.filter((l) => l.tool_calls || l.role === "tool").length} tool calls</summary>
              <div className="mt-1 space-y-1 pl-3 border-l border-border/40">{msg.toolLog!.map((log, i) => (<div key={i} className="text-[10px]">{log.tool_calls && <div className="text-amber-600">→ called: {(log.tool_calls as Array<{ name: string }>).map((tc) => tc.name).join(", ")}</div>}{log.role === "tool" && <div className="text-emerald-600 truncate">← {(log.content || "").slice(0, 80)}...</div>}</div>))}</div>
            </details>
          )}
          <div className={`flex gap-1 mt-0.5 ${isUser ? "justify-end" : ""}`}>
            <button onClick={() => { navigator.clipboard.writeText(msg.content); setCopiedId(msg.id); setTimeout(() => setCopiedId(null), 1500); }} className="text-[9px] text-muted-foreground hover:text-foreground flex items-center gap-0.5">{copiedId === msg.id ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}copy</button>
            <button onClick={() => forkFrom(msg.id)} className="text-[9px] text-muted-foreground hover:text-foreground flex items-center gap-0.5" title="Fork from here"><GitBranch className="h-2.5 w-2.5" />fork</button>
          </div>
        </div>
      </div>
    );
  };

  const hasMessages = Object.keys(messages).length > 0;
  const isStreaming = conversationPath.some((m) => m.streaming);

  return (
    <div className="h-full flex flex-col min-h-0 bg-card/30">
      <div className="border-b border-border p-2 flex items-center gap-2 shrink-0">
        <Button variant="ghost" size="sm" className="h-6 w-6 p-0 shrink-0" onClick={() => setSidebarOpen((s) => !s)} title={sidebarOpen ? "Hide conversation list" : "Show conversation list"}>{sidebarOpen ? <PanelLeftClose className="h-3.5 w-3.5" /> : <PanelLeftOpen className="h-3.5 w-3.5" />}</Button>
        <Bot className="h-4 w-4 text-primary" /><span className="text-xs font-semibold">AI Copilot</span>
        <div className="flex-1" />
        {comprehension && <Badge variant="secondary" className="text-[9px] h-5 bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"><Brain className="h-2.5 w-2.5 mr-0.5" />comprehended</Badge>}
        <Button variant="outline" size="sm" className="h-6 text-[10px] shrink-0" onClick={comprehend} disabled={comprehending || rawSpans.length === 0} title="Comprehend trace schema">{comprehending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Brain className="h-3 w-3" />}</Button>
        <Button variant={testMode ? "default" : "ghost"} size="sm" className="h-6 w-6 p-0 shrink-0" onClick={() => setTestMode((t) => !t)} title={testMode ? "Test mode ON" : "Test mode OFF"}><Sparkles className="h-3 w-3" /></Button>
        <Button variant="ghost" size="sm" className="h-6 w-6 p-0 shrink-0" onClick={() => setSlashMgrOpen(true)} title="Manage slash commands"><Terminal className="h-3.5 w-3.5" /></Button>
        {onCollapse && <Button variant="ghost" size="sm" className="h-6 w-6 p-0 shrink-0" onClick={onCollapse} title="Collapse chat panel"><PanelRightClose className="h-3.5 w-3.5" /></Button>}
      </div>
      <SlashCommandManager open={slashMgrOpen} onOpenChange={setSlashMgrOpen} />
      <div className="flex-1 flex min-h-0">
        {sidebarOpen && (
          <div className="w-[185px] shrink-0 border-r border-border flex flex-col min-h-0">
            <div className="p-1.5 shrink-0"><Button variant="outline" size="sm" className="w-full h-7 text-[11px]" onClick={startNewChat}><Plus className="h-3 w-3 mr-1" />New chat</Button></div>
            <div className="flex-1 overflow-y-auto overflow-x-hidden px-1.5 pb-1.5 min-h-0">
              {hasMessages ? (<div className="space-y-0.5"><div className="text-[9px] uppercase tracking-wider text-muted-foreground px-1 py-1">Conversations</div>{rootMessages.map((msg) => renderConversationItem(msg))}</div>) : (<div className="text-[10px] text-muted-foreground text-center px-2 py-4">No conversations yet</div>)}
            </div>
            <div className="p-1.5 border-t border-border shrink-0"><label className="text-[9px] text-muted-foreground flex items-center justify-between"><span>Max tool calls</span><input type="number" min="1" max="50" value={maxIterations} onChange={(e) => setMaxIterations(Math.max(1, Number(e.target.value)))} className="w-10 text-[10px] text-center border border-border rounded px-1 py-0.5 bg-background" /></label></div>
          </div>
        )}
        <div className="flex-1 flex flex-col min-w-0">
          <div ref={scrollRef} className="flex-1 overflow-auto p-3 space-y-3 min-h-0">
            {conversationPath.length === 0 ? (
              <div className="h-full flex items-center justify-center text-center p-4"><div className="max-w-[240px]">
                <Sparkles className="h-8 w-8 mx-auto mb-2 text-primary/50" />
                <p className="text-xs text-muted-foreground">Ask me anything about the trace. Use <code className="text-[10px] bg-muted px-1 py-0.5 rounded">@current</code> to refer to the selected node.</p>
                <div className="mt-3 space-y-1 text-left">
                  <SuggestionButton text="Explain this trace" onClick={() => sendMessage("Explain what this trace represents — its structure, key spans, and overall purpose.", null)} />
                  <SuggestionButton text="Find the root cause of any errors" onClick={() => sendMessage("Are there any error spans? Trace back to the root cause.", null)} />
                  <SuggestionButton text="@current why did this node fail?" onClick={() => sendMessage("@current explain the root cause of the error in this node.", null)} disabled={!selectedSpanId} />
                </div>
              </div></div>
            ) : conversationPath.map((msg) => renderMessage(msg))}
            {loading && !isStreaming && (<div className="flex gap-2"><div className="shrink-0 h-6 w-6 rounded-full bg-muted flex items-center justify-center"><Bot className="h-3 w-3 text-muted-foreground" /></div><div className="bg-muted/60 rounded-lg px-3 py-2"><Loader2 className="h-3 w-3 animate-spin text-muted-foreground" /></div></div>)}
            {/* Highlight artifacts — clickable cards that toggle node glow on the graph */}
            {highlightArtifacts && highlightArtifacts.length > 0 && (
              <div className="space-y-1 pt-2">
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Highlight Artifacts</div>
                {highlightArtifacts.map(art => (
                  <div key={art.id} className={`flex items-center gap-2 p-1.5 rounded-md border transition-colors cursor-pointer ${art.active ? "bg-muted/60" : "bg-transparent opacity-60"}`}
                    onClick={() => onToggleArtifact?.(art.id)}
                    style={art.active ? { borderColor: art.color, boxShadow: `0 0 4px ${art.color}40` } : {}}>
                    {/* Color dot / toggle indicator */}
                    <span className="shrink-0 h-3 w-3 rounded-full" style={{ backgroundColor: art.active ? art.color : "transparent", border: `2px solid ${art.color}` }} />
                    <span className="flex-1 min-w-0 text-[11px] font-medium truncate">{art.title}</span>
                    <span className="text-[9px] text-muted-foreground shrink-0">{art.nodeIds.length} nodes</span>
                    {/* Remove button */}
                    <button onClick={(e) => { e.stopPropagation(); onRemoveArtifact?.(art.id); }} className="shrink-0 p-0.5 rounded hover:bg-red-100 text-muted-foreground hover:text-red-600" title="Remove">
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="border-t border-border p-2 shrink-0 relative">
            {selectedSpanId && <div className="text-[9px] text-muted-foreground mb-1 flex items-center gap-1"><Badge variant="secondary" className="text-[9px] h-4 px-1">@current</Badge>= selected node</div>}
            {/* Slash command autocomplete dropdown */}
            {slashMenuOpen && slashCommands.length > 0 && (
              <div className="absolute bottom-full left-2 right-2 mb-1 bg-background border border-border rounded-md shadow-lg max-h-48 overflow-y-auto z-50">
                {slashCommands
                  .filter(cmd => cmd.command.toLowerCase().includes(slashFilter.toLowerCase()))
                  .map(cmd => (
                    <button
                      key={cmd.id}
                      onClick={() => {
                        // Replace the slash command text with the command name, keep it ready to send
                        setInput(cmd.command + " ");
                        setSlashMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 hover:bg-muted/60 text-left text-[11px]"
                    >
                      <span className="text-sm">{cmd.icon || "⚡"}</span>
                      <span className="font-mono font-semibold text-primary">{cmd.command}</span>
                      <span className="text-muted-foreground truncate flex-1">{cmd.description}</span>
                    </button>
                  ))}
              </div>
            )}
            <div className="flex gap-1.5 items-end">
              <Textarea value={input} onChange={(e) => {
                const val = e.target.value;
                setInput(val);
                // Check if user is typing a slash command
                if (val.startsWith("/")) {
                  setSlashMenuOpen(true);
                  setSlashFilter(val);
                } else {
                  setSlashMenuOpen(false);
                }
              }} onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (!loading && input.trim()) {
                    // Check if input matches a slash command
                    const matchedCmd = slashCommands.find(cmd => input.trim().startsWith(cmd.command));
                    if (matchedCmd) {
                      // Extract any text after the command
                      const restOfInput = input.trim().slice(matchedCmd.command.length).trim();
                      const userMessage = restOfInput || matchedCmd.description;
                      sendMessage(userMessage, activeId, { slashCommandInstruction: matchedCmd.instruction });
                    } else {
                      sendMessage(input, activeId);
                    }
                    setSlashMenuOpen(false);
                  }
                }
                if (e.key === "Escape" && slashMenuOpen) {
                  setSlashMenuOpen(false);
                  e.stopPropagation();
                }
              }} placeholder={selectedSpanId ? "Ask about @current or the trace... (type / for commands)" : "Ask about the trace... (type / for commands)"} className="text-xs min-h-[36px] max-h-[120px] resize-y" rows={1} disabled={loading && !isStreaming} />
              {loading ? <Button size="sm" variant="destructive" className="h-8 px-2 shrink-0" onClick={stopAgent} title="Stop agent"><Square className="h-3 w-3" /></Button> : <Button size="sm" className="h-8 px-2 shrink-0" onClick={() => {
                if (!input.trim()) return;
                const matchedCmd = slashCommands.find(cmd => input.trim().startsWith(cmd.command));
                if (matchedCmd) {
                  const restOfInput = input.trim().slice(matchedCmd.command.length).trim();
                  const userMessage = restOfInput || matchedCmd.description;
                  sendMessage(userMessage, activeId, { slashCommandInstruction: matchedCmd.instruction });
                } else {
                  sendMessage(input, activeId);
                }
                setSlashMenuOpen(false);
              }} disabled={!input.trim()}><Send className="h-3 w-3" /></Button>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SuggestionButton({ text, onClick, disabled }: { text: string; onClick: () => void; disabled?: boolean }) {
  return <button onClick={onClick} disabled={disabled} className="w-full text-left text-[10px] px-2 py-1.5 rounded border border-border/60 hover:bg-muted/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">{text}</button>;
}

function findForks(rootMsg: ChatMessage, allMsgs: Record<string, ChatMessage>): ChatMessage[] {
  const forks: ChatMessage[] = []; const visited = new Set<string>();
  function walk(msg: ChatMessage) { if (visited.has(msg.id)) return; visited.add(msg.id); const children = Object.values(allMsgs).filter((m) => m.parentId === msg.id); if (children.length > 1) forks.push(msg); children.forEach(walk); }
  walk(rootMsg); return forks;
}
function getLastInBranch(start: ChatMessage, allMsgs: Record<string, ChatMessage>, activeId: string | null): string {
  let cur: ChatMessage | undefined = start;
  while (cur) { const children = Object.values(allMsgs).filter((m) => m.parentId === cur!.id).sort((a, b) => a.ts - b.ts); if (children.length === 0) return cur.id; const activeChild = activeId ? children.find((c) => isAncestor(c, activeId, allMsgs) || c.id === activeId) : null; cur = activeChild || children[children.length - 1]; }
  return start.id;
}
function isAncestor(ancestor: ChatMessage, descendantId: string, allMsgs: Record<string, ChatMessage>): boolean {
  let cur: ChatMessage | undefined = allMsgs[descendantId]; while (cur) { if (cur.parentId === ancestor.id) return true; cur = cur.parentId ? allMsgs[cur.parentId] : undefined; } return false;
}
function isOnPath(msg: ChatMessage, activeId: string | null, allMsgs: Record<string, ChatMessage>): boolean {
  if (!activeId) return false; let cur: ChatMessage | undefined = allMsgs[activeId]; while (cur) { if (cur.id === msg.id) return true; cur = cur.parentId ? allMsgs[cur.parentId] : undefined; } return false;
}
