// LLM tools — functions the agent can call to inspect the trace.
import type { EnrichedSpan } from "../trace-types";

export interface ToolContext {
  spans: EnrichedSpan[];
  selectedSpanId: string | null;
}

export interface ToolResult {
  success: boolean;
  output: string;
  data?: unknown;
  /** If set, the frontend will highlight these node IDs on the graph with a pulsing glow */
  highlightNodes?: string[];
}

/** read_node(span_id) — fetch full details of a span. Handles partial/truncated IDs. */
export function toolReadNode(ctx: ToolContext, args: { span_id?: string }): ToolResult {
  const id = args.span_id || ctx.selectedSpanId;
  if (!id) return { success: false, output: "No span_id provided and no span is currently selected." };
  let span = ctx.spans.find((s) => s.context.span_id === id);
  if (!span) span = ctx.spans.find((s) => s.context.span_id.startsWith(id));
  if (!span) return { success: false, output: `Span with id '${id}' not found. Available: ${ctx.spans.length} spans.` };
  return { success: true, output: JSON.stringify(span, null, 2), data: span };
}

/** grep(query, scope?, limit?) — search across all spans */
export function toolGrep(ctx: ToolContext, args: { query: string; scope?: "name" | "attributes" | "all"; limit?: number }): ToolResult {
  const { query, scope = "all", limit = 20 } = args;
  if (!query) return { success: false, output: "No query provided." };
  const lower = query.toLowerCase();
  const matches: Array<{ span: EnrichedSpan; matchedIn: string; snippet: string }> = [];
  for (const span of ctx.spans) {
    let matched = false; let matchedIn = ""; let snippet = "";
    if (scope === "name" || scope === "all") {
      if (span.name.toLowerCase().includes(lower)) { matched = true; matchedIn = "name"; snippet = span.name; }
    }
    if (!matched && (scope === "attributes" || scope === "all")) {
      for (const [k, v] of Object.entries(span.attributes)) {
        const kMatch = k.toLowerCase().includes(lower);
        const vMatch = (typeof v === "string" && v.toLowerCase().includes(lower)) || (typeof v === "number" && String(v).includes(lower)) || (typeof v === "boolean" && String(v).includes(lower));
        if (kMatch || vMatch) { matched = true; matchedIn = "attributes"; const valStr = typeof v === "string" ? v : JSON.stringify(v); snippet = `${k}: ${valStr.slice(0, 200)}`; break; }
      }
    }
    if (!matched && scope === "all" && span.status.description?.toLowerCase().includes(lower)) { matched = true; matchedIn = "status.description"; snippet = span.status.description.slice(0, 200); }
    if (matched) { matches.push({ span, matchedIn, snippet }); if (matches.length >= limit) break; }
  }
  if (matches.length === 0) return { success: true, output: `No matches found for '${query}'.` };
  const lines = matches.map((m) => `[${m.span.context.span_id.slice(0, 16)}] ${m.span.name} (${m.matchedIn})\n  ${m.snippet}`);
  return { success: true, output: `Found ${matches.length} match(es) for '${query}':\n\n${lines.join("\n\n")}`, data: matches.map((m) => ({ span_id: m.span.context.span_id, name: m.span.name, matchedIn: m.matchedIn, snippet: m.snippet })) };
}

/** list_children(span_id) — get direct children. Handles partial IDs. */
export function toolListChildren(ctx: ToolContext, args: { span_id?: string }): ToolResult {
  const id = args.span_id || ctx.selectedSpanId;
  if (!id) return { success: false, output: "No span_id provided." };
  let span = ctx.spans.find((s) => s.context.span_id === id);
  if (!span) span = ctx.spans.find((s) => s.context.span_id.startsWith(id));
  if (!span) return { success: false, output: `Span '${id}' not found. Tried exact + prefix match. Available: ${ctx.spans.length} spans.` };
  const fullId = span.context.span_id;
  const children = ctx.spans.filter((s) => s.parent_id === fullId).sort((a, b) => a.start_ms - b.start_ms);
  if (children.length === 0) return { success: true, output: `Span '${span.name}' has no children (leaf node).` };
  const lines = children.map((c) => `[${c.context.span_id.slice(0, 16)}] ${c.name} | ${c.category} | ${c.status.status_code} | ${c.duration_ms}ms`);
  return { success: true, output: `Children of '${span.name}' (${children.length}):\n${lines.join("\n")}`, data: children.map((c) => ({ span_id: c.context.span_id, name: c.name, category: c.category, status: c.status.status_code, duration_ms: c.duration_ms })) };
}

/** get_path(span_id) — get path from root to this span. Handles partial IDs. */
export function toolGetPath(ctx: ToolContext, args: { span_id?: string }): ToolResult {
  const id = args.span_id || ctx.selectedSpanId;
  if (!id) return { success: false, output: "No span_id provided." };
  const byId = new Map(ctx.spans.map((s) => [s.context.span_id, s] as const));
  let startSpan = byId.get(id);
  if (!startSpan) startSpan = ctx.spans.find((s) => s.context.span_id.startsWith(id));
  if (!startSpan) return { success: false, output: `Span '${id}' not found (tried exact + prefix match).` };
  const path: EnrichedSpan[] = [];
  let current: EnrichedSpan | undefined = startSpan;
  while (current) { path.unshift(current); current = current.parent_id ? byId.get(current.parent_id) : undefined; }
  const lines = path.map((s, i) => `${"  ".repeat(i)}[${s.context.span_id.slice(0, 16)}] ${s.name} (${s.category}, ${s.status.status_code}, ${s.duration_ms}ms)`);
  return { success: true, output: `Path from root to '${path[path.length - 1].name}' (${path.length} spans):\n${lines.join("\n")}`, data: path.map((s) => ({ span_id: s.context.span_id, name: s.name, depth: s.depth })) };
}

/** trace_summary() — high-level overview */
export function toolTraceSummary(ctx: ToolContext): ToolResult {
  const spans = ctx.spans;
  if (spans.length === 0) return { success: false, output: "No spans loaded." };
  const errors = spans.filter((s) => s.isError);
  const llmCalls = spans.filter((s) => s.isLLMCall);
  const roots = spans.filter((s) => s.isRoot);
  const maxDepth = Math.max(...spans.map((s) => s.depth));
  const byCat: Record<string, number> = {};
  for (const s of spans) byCat[s.category] = (byCat[s.category] || 0) + 1;
  const minStart = Math.min(...spans.map((s) => s.start_ms));
  const maxEnd = Math.max(...spans.map((s) => s.end_ms));
  const wallMs = maxEnd - minStart;
  const inputTokens = llmCalls.reduce((acc, s) => acc + (typeof s.attributes["gen_ai.usage.input_tokens"] === "number" ? s.attributes["gen_ai.usage.input_tokens"] as number : 0), 0);
  const outputTokens = llmCalls.reduce((acc, s) => acc + (typeof s.attributes["gen_ai.usage.output_tokens"] === "number" ? s.attributes["gen_ai.usage.output_tokens"] as number : 0), 0);
  const namespaces = new Set<string>();
  for (const s of spans) { for (const k of Object.keys(s.attributes)) namespaces.add(k.split(".")[0]); }
  const summary = {
    totalSpans: spans.length, errors: errors.length, llmCalls: llmCalls.length, maxDepth,
    wallDurationMs: wallMs, inputTokens, outputTokens,
    rootSpan: roots[0]?.name || "unknown",
    service: roots[0]?.resource.attributes["service.name"] || "unknown",
    categories: byCat, attributeNamespaces: Array.from(namespaces).sort(),
    errorSpans: errors.map((s) => ({ span_id: s.context.span_id, name: s.name, description: s.status.description })),
  };
  return { success: true, output: JSON.stringify(summary, null, 2), data: summary };
}

/** python_exec(code) — execute JS/Python-like code on the spans data */
export function toolPythonExec(ctx: ToolContext, args: { code: string }): ToolResult {
  const { code } = args;
  if (!code) return { success: false, output: "No code provided." };
  try {
    let jsCode = code
      .replace(/^\s*print\((.+)\)\s*$/gm, "console.log($1);")
      .replace(/None/g, "null").replace(/True/g, "true").replace(/False/g, "false");
    const spansData = ctx.spans.map((s) => ({
      name: s.name, span_id: s.context.span_id, parent_id: s.parent_id, kind: s.kind,
      start_ms: s.start_ms, end_ms: s.end_ms, duration_ms: s.duration_ms,
      status_code: s.status.status_code, status_description: s.status.description,
      category: s.category, is_error: s.isError, is_llm_call: s.isLLMCall, depth: s.depth,
      attributes: s.attributes, resource_attributes: s.resource.attributes,
    }));
    const logs: string[] = [];
    const mockConsole = {
      log: (...args: unknown[]) => { logs.push(args.map((a) => (typeof a === "object" ? JSON.stringify(a, null, 2) : String(a))).join(" ")); },
      error: (...args: unknown[]) => { logs.push("[ERROR] " + args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ")); },
      warn: (...args: unknown[]) => { logs.push("[WARN] " + args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ")); },
    };
    const fn = new Function("spans", "console", jsCode);
    const result = fn(spansData, mockConsole);
    let output = logs.join("\n");
    if (result !== undefined) { const resultStr = typeof result === "object" ? JSON.stringify(result, null, 2) : String(result); output = output ? output + "\n--- result ---\n" + resultStr : resultStr; }
    return { success: true, output: output || "(no output)" };
  } catch (e) {
    return { success: false, output: `Execution error: ${(e as Error).message}` };
  }
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (ctx: ToolContext, args: Record<string, unknown>) => ToolResult;
}

/** highlight_nodes(span_ids, title?, color?) — creates a clickable highlight artifact in the chat.
 *  Instead of directly glowing nodes, this creates a card that the user can toggle on/off.
 *  Multiple artifacts can exist simultaneously, each highlighting different node sets.
 *  The agent can create multiple artifacts to show different paths/chains at once. */
export function toolHighlightNodes(ctx: ToolContext, args: { span_ids: string[]; title?: string; color?: string }): ToolResult {
  const ids = args.span_ids || [];
  if (ids.length === 0) {
    return { success: false, output: "No span_ids provided." };
  }
  // Resolve partial IDs to full IDs
  const resolved: string[] = [];
  for (const partialId of ids) {
    let span = ctx.spans.find((s) => s.context.span_id === partialId);
    if (!span) span = ctx.spans.find((s) => s.context.span_id.startsWith(partialId));
    if (span) resolved.push(span.context.span_id);
  }
  if (resolved.length === 0) {
    return { success: false, output: `No spans found matching the provided IDs.` };
  }
  const colors = ["#06b6d4", "#f59e0b", "#ec4899", "#8b5cf6", "#10b981", "#ef4444"];
  const color = args.color || colors[Math.floor(Math.random() * colors.length)];
  const title = args.title || `Highlight: ${resolved.length} nodes`;
  return {
    success: true,
    output: `Created a highlight artifact "${title}" with ${resolved.length} node(s). The user can toggle it on/off in the chat to glow these nodes: ${resolved.map((id) => id.slice(0, 12)).join(", ")}`,
    highlightNodes: resolved,
    // Artifact data for the frontend
    data: {
      type: "highlight_artifact",
      title,
      color,
      nodeIds: resolved,
      nodeCount: resolved.length,
    },
  };
}

export const TOOLS: ToolDef[] = [
  { name: "read_node", description: "Fetch the full details of a span by its ID. If span_id is omitted, uses the currently selected span. Supports partial ID prefix matching.", parameters: { type: "object", properties: { span_id: { type: "string", description: "The span ID to read. Can be a partial ID (prefix match)." } } }, execute: (ctx, args) => toolReadNode(ctx, args as { span_id?: string }) },
  { name: "grep", description: "Search across all spans for a text pattern. Searches span names, attribute keys, attribute values, and status descriptions.", parameters: { type: "object", properties: { query: { type: "string", description: "The search string (case-insensitive)" }, scope: { type: "string", enum: ["name", "attributes", "all"], description: "Where to search. Default: 'all'" }, limit: { type: "number", description: "Max results. Default: 20" } }, required: ["query"] }, execute: (ctx, args) => toolGrep(ctx, args as { query: string; scope?: string; limit?: number }) },
  { name: "list_children", description: "List the direct children of a span, sorted by start time.", parameters: { type: "object", properties: { span_id: { type: "string", description: "The parent span ID. If omitted, uses the currently selected span." } } }, execute: (ctx, args) => toolListChildren(ctx, args as { span_id?: string }) },
  { name: "get_path", description: "Get the full path from the root span down to the specified span.", parameters: { type: "object", properties: { span_id: { type: "string", description: "The span ID. If omitted, uses the currently selected span." } } }, execute: (ctx, args) => toolGetPath(ctx, args as { span_id?: string }) },
  { name: "trace_summary", description: "Get a high-level overview of the entire trace: total spans, errors, LLM calls, depth, duration, token usage, categories, and attribute namespaces. Always call this first when analyzing a new trace.", parameters: { type: "object", properties: {} }, execute: (ctx) => toolTraceSummary(ctx) },
  { name: "python_exec", description: "Execute code to analyze the trace data. The variable `spans` is available as a list of span objects. Use console.log() to print results. Accepts Python-like syntax (print -> console.log, None -> null, True -> true).", parameters: { type: "object", properties: { code: { type: "string", description: "The code to execute" } }, required: ["code"] }, execute: (ctx, args) => toolPythonExec(ctx, args as { code: string }) },
  { name: "highlight_nodes", description: "Create a clickable highlight artifact in the chat. The user can toggle it on/off to glow specific nodes on the graph. Use this to show causal chains, error paths, or any relevant subset of nodes. Multiple artifacts can coexist — each highlights a different set. The tool returns a card the user clicks to toggle the glow.", parameters: { type: "object", properties: { span_ids: { type: "array", items: { type: "string" }, description: "Array of span IDs (full or partial) to highlight" }, title: { type: "string", description: "Title for the highlight artifact (e.g. 'Error causal chain', 'Slowest spans')" }, color: { type: "string", description: "Glow color as hex (e.g. '#06b6d4'). Random if omitted." } }, required: ["span_ids"] }, execute: (ctx, args) => toolHighlightNodes(ctx, args as { span_ids: string[]; title?: string; color?: string }) },
];

export function getToolDefinitions() {
  return TOOLS.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.parameters } }));
}

export function executeTool(name: string, ctx: ToolContext, args: Record<string, unknown>): ToolResult {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { success: false, output: `Unknown tool: ${name}` };
  try { return tool.execute(ctx, args); } catch (e) { return { success: false, output: `Tool execution error: ${(e as Error).message}` }; }
}
