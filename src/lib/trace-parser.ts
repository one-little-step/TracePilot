import type {
  EnrichedSpan,
  SpanCategory,
  TimelinePhase,
  TraceSpan,
} from "./trace-types";

// ---------- Parsing & validation ----------

export function parseTraceInput(text: string): TraceSpan[] {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Empty input");
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch (e) {
    throw new Error("Invalid JSON: " + (e as Error).message);
  }

  // Accept either an array of spans or an object with .spans / .data
  let spans: unknown;
  if (Array.isArray(data)) {
    spans = data;
  } else if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.spans)) {
      spans = obj.spans;
    } else if (Array.isArray(obj.data)) {
      spans = obj.data;
    } else {
      throw new Error("Expected a JSON array of spans or {spans: [...]}");
    }
  } else {
    throw new Error("Expected a JSON array of spans or {spans: [...]}");
  }

  if (!Array.isArray(spans) || spans.length === 0) {
    throw new Error("No spans found in input");
  }

  // Basic shape validation
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i] as Record<string, unknown>;
    if (!s || typeof s !== "object") {
      throw new Error("Span #" + (i + 1) + " is not an object");
    }
    const ctx = s.context as Record<string, unknown> | undefined;
    if (!ctx || !ctx.span_id) {
      throw new Error("Span #" + (i + 1) + " missing context.span_id");
    }
    if (!s.start_time || !s.end_time) {
      throw new Error("Span #" + (i + 1) + " missing start_time / end_time");
    }
  }
  return spans as TraceSpan[];
}

// ---------- Enrichment ----------

function isoToMs(iso: string): number {
  return Date.parse(iso);
}

function classify(span: TraceSpan): SpanCategory {
  const name = span.name || "";
  const opName = (span.attributes["gen_ai.operation.name"] as string) || "";
  const tloopKind = (span.attributes["traceloop.span.kind"] as string) || "";

  if (opName === "chat" || name.includes(".chat") || name.includes("ChatLiteLLM")) {
    return "llm_call";
  }
  if (opName === "invoke_agent") return "invoke_agent";
  if (tloopKind === "workflow") return "workflow";
  if (opName === "execute_task" || name.startsWith("execute_task")) return "task";
  if (name.includes("agent.") && name.includes(".run")) return "agent_run";
  if (name.startsWith("gaia_agent.")) return "node";
  if (opName === "execute_tool" || name.toLowerCase().includes("tool")) return "tool_call";
  if (span.parent_id === null) return "root";
  return "other";
}

function shortLabel(span: TraceSpan, category: SpanCategory): string {
  const n = span.name;
  if (category === "llm_call") {
    const model = span.attributes["traceloop.association.properties.ls_model_name"];
    return model ? "LLM · " + String(model).split("/").pop() : "LLM call";
  }
  if (category === "task") {
    const m = n.match(/execute_task\s+(.+)$/);
    return m ? "task: " + m[1] : n;
  }
  if (category === "node") {
    const m = n.match(/gaia_agent\.(\w+)/);
    return m ? "node: " + m[1] : n;
  }
  if (category === "workflow") return "workflow";
  if (category === "invoke_agent") {
    return "invoke: " + (span.attributes["gen_ai.agent.name"] as string || "?");
  }
  return n;
}

export function enrichSpans(spans: TraceSpan[]): EnrichedSpan[] {
  const byId = new Map<string, EnrichedSpan>();
  const enriched = spans.map((s) => {
    const start_ms = isoToMs(s.start_time);
    const end_ms = isoToMs(s.end_time);
    const category = classify(s);
    const isError = s.status?.status_code === "ERROR";
    const e: EnrichedSpan = {
      ...s,
      start_ms,
      end_ms,
      duration_ms: Math.max(0, end_ms - start_ms),
      children: [],
      depth: 0,
      category,
      isError,
      isLLMCall: category === "llm_call",
      isRoot: s.parent_id === null,
      shortLabel: shortLabel(s, category),
    };
    byId.set(s.context.span_id, e);
    return e;
  });

  // Wire up children
  const roots: EnrichedSpan[] = [];
  for (const e of enriched) {
    if (e.parent_id && byId.has(e.parent_id)) {
      byId.get(e.parent_id)!.children.push(e);
    } else {
      roots.push(e);
    }
  }
  // Assign depth via DFS
  const assignDepth = (node: EnrichedSpan, d: number) => {
    node.depth = d;
    for (const c of node.children) assignDepth(c, d + 1);
  };
  roots.forEach((r) => assignDepth(r, 0));

  return enriched;
}

export function findRoots(spans: EnrichedSpan[]): EnrichedSpan[] {
  return spans.filter(
    (s) => s.isRoot || !spans.some((p) => p.context.span_id === s.parent_id)
  );
}

// ---------- Timeline ----------

export interface TimelineRange {
  min: number;
  max: number;
  total: number;
}

export function computeTimelineRange(
  spans: EnrichedSpan[]
): TimelineRange | null {
  if (spans.length === 0) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const s of spans) {
    if (s.start_ms < min) min = s.start_ms;
    if (s.end_ms > max) max = s.end_ms;
  }
  if (!isFinite(min) || !isFinite(max)) return null;
  return { min, max, total: Math.max(1, max - min) };
}

export function phaseAt(span: EnrichedSpan, t: number): TimelinePhase {
  if (t < span.start_ms) return "not_started";
  if (t >= span.end_ms) return span.isError ? "completed_error" : "completed";
  return span.isError ? "active_error" : "active";
}

// ---------- Token / stats aggregation ----------

export interface TraceStats {
  totalSpans: number;
  errors: number;
  llmCalls: number;
  totalDurationMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  errorSpans: EnrichedSpan[];
  byCategory: Record<string, number>;
}

export function computeStats(spans: EnrichedSpan[]): TraceStats {
  let errors = 0;
  let llmCalls = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  const errorSpans: EnrichedSpan[] = [];
  const byCategory: Record<string, number> = {};
  let minStart = Infinity;
  let maxEnd = -Infinity;

  for (const s of spans) {
    byCategory[s.category] = (byCategory[s.category] || 0) + 1;
    if (s.isError) {
      errors++;
      errorSpans.push(s);
    }
    if (s.isLLMCall) {
      llmCalls++;
      const it = s.attributes["gen_ai.usage.input_tokens"];
      const ot = s.attributes["gen_ai.usage.output_tokens"];
      if (typeof it === "number") totalInputTokens += it;
      if (typeof ot === "number") totalOutputTokens += ot;
    }
    if (s.start_ms < minStart) minStart = s.start_ms;
    if (s.end_ms > maxEnd) maxEnd = s.end_ms;
  }

  return {
    totalSpans: spans.length,
    errors,
    llmCalls,
    totalDurationMs: isFinite(minStart) ? Math.max(0, maxEnd - minStart) : 0,
    totalInputTokens,
    totalOutputTokens,
    errorSpans,
    byCategory,
  };
}

// ---------- Formatting helpers ----------

export function formatMs(ms: number): string {
  if (ms < 1) return "<1ms";
  if (ms < 1000) return ms.toFixed(0) + "ms";
  return (ms / 1000).toFixed(2) + "s";
}

export function formatTimestamp(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString(undefined, {
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

// Heuristic: try to pretty-print a stringified JSON attribute value.
// IMPORTANT: standard JSON.stringify escapes \n inside string values back to
// literal "\\n", which is unreadable for humans. We use a custom pretty-printer
// that keeps real newlines inside string values so <pre> renders them as breaks.
export function tryPrettyJson(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      return prettyPrintJson(parsed, 0);
    } catch {
      return null;
    }
  }
  return null;
}

// ---------- Custom JSON pretty-printer ----------
// Like JSON.stringify(obj, null, 2) BUT keeps real newlines / tabs inside
// string values instead of escaping them to \n / \t. This makes the output
// actually readable when rendered inside a <pre> block.
//
// Strings are emitted with double quotes; control chars that AREN'T newline
// or tab are still escaped (e.g. \u0000). Newlines inside strings become real
// line breaks (with continuation indentation), tabs become real tabs.
const INDENT_STR = "  ";

function prettyPrintJson(value: unknown, depth: number): string {
  const indent = INDENT_STR.repeat(depth);
  const childIndent = INDENT_STR.repeat(depth + 1);

  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "string") return prettyPrintString(value);

  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const items = value.map((v) => childIndent + prettyPrintJson(v, depth + 1));
    return "[\n" + items.join(",\n") + "\n" + indent + "]";
  }

  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "{}";
    const items = entries.map(
      ([k, v]) => childIndent + prettyPrintString(k) + ": " + prettyPrintJson(v, depth + 1)
    );
    return "{\n" + items.join(",\n") + "\n" + indent + "}";
  }

  return prettyPrintString(String(value));
}

// Emit a JSON string literal but keep real newlines as actual line breaks
// (so a <pre> block renders them visibly) and real tabs as spaces.
function prettyPrintString(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const code = s.charCodeAt(i);
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\n"; // REAL newline — <pre> will render as line break
    else if (ch === "\r") {
      // skip — \r\n becomes just \n
    } else if (ch === "\t") out += "  "; // render tab as 2 spaces for alignment
    else if (code < 0x20) out += "\\u" + code.toString(16).padStart(4, "0");
    else out += ch;
  }
  out += '"';
  return out;
}
