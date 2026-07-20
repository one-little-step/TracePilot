// Schema comprehension — builds a compressed understanding of a trace's schema.
import type { EnrichedSpan } from "../trace-types";
import { chatCompletion, type ChatMessage } from "./client";

export interface SchemaComprehension {
  summary: string;
  attributeSchema: Record<string, Record<string, string>>;
  spanCategories: Record<string, { count: number; description: string; exampleSpanId: string }>;
  patterns: string[];
  generatedAt: string;
  sampledSpanIds: string[];
}

const MAX_SPANS_PER_BATCH = 5;

function truncateSpanForLLM(span: EnrichedSpan): Record<string, unknown> {
  const attrs: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(span.attributes)) {
    if (typeof v === "string" && v.length > 500) attrs[k] = v.slice(0, 500) + "...[truncated]";
    else attrs[k] = v;
  }
  return {
    name: span.name, category: span.category, kind: span.kind,
    status_code: span.status.status_code, status_description: span.status.description,
    duration_ms: span.duration_ms, depth: span.depth,
    parent_id: span.parent_id ? span.parent_id.slice(0, 16) : null,
    attributes: attrs, resource_attributes: span.resource.attributes,
  };
}

function buildBatchPrompt(spans: EnrichedSpan[], batchNum: number, totalBatches: number, prevSummary?: string): ChatMessage[] {
  const system: ChatMessage = {
    role: "system",
    content: `You are a trace schema analyst. You analyze OpenTelemetry trace spans to build a comprehensive understanding of their structure, attribute schema, and notable patterns.

Focus on:
1. What span categories exist and what each does
2. What attribute namespaces exist and what each key means
3. Notable patterns: errors, timing anomalies, token usage, retry patterns
4. How spans relate (parent-child, error propagation)

Return a JSON object:
{
  "summary": "1-2 paragraph overview",
  "attributeSchema": { "namespace": { "key.name": "description" } },
  "spanCategories": { "category": "description" },
  "patterns": ["pattern 1", "pattern 2"]
}

Only return valid JSON, no prose.`,
  };
  const batchSpans = spans.map(truncateSpanForLLM);
  const user: ChatMessage = {
    role: "user",
    content: `${prevSummary ? `Previous understanding (batch ${batchNum - 1}/${totalBatches}):\n${prevSummary}\n\n---\n\n` : ""}Batch ${batchNum}/${totalBatches}. Here are ${spans.length} spans. Analyze them and ${prevSummary ? "update" : "build"} the schema understanding:\n\n${JSON.stringify(batchSpans, null, 2)}`,
  };
  return [system, user];
}

export async function comprehendTrace(spans: EnrichedSpan[], options?: { signal?: AbortSignal; onProgress?: (msg: string) => void }): Promise<SchemaComprehension> {
  const { signal, onProgress } = options || {};
  if (spans.length === 0) throw new Error("No spans to comprehend.");
  const sorted = [...spans].sort((a, b) => a.start_ms - b.start_ms);
  let spansToAnalyze = sorted;
  if (sorted.length > 30) {
    onProgress?.(`Large trace (${sorted.length} spans). Sampling 30 representative spans...`);
    const errors = sorted.filter((s) => s.isError);
    const roots = sorted.filter((s) => s.isRoot);
    const others = sorted.filter((s) => !s.isError && !s.isRoot);
    const sampleStep = Math.max(1, Math.floor(others.length / (30 - errors.length - roots.length)));
    const sampled = [...roots, ...errors, ...others.filter((_, i) => i % sampleStep === 0)].slice(0, 30);
    spansToAnalyze = sampled.sort((a, b) => a.start_ms - b.start_ms);
  }
  const batches: EnrichedSpan[][] = [];
  for (let i = 0; i < spansToAnalyze.length; i += MAX_SPANS_PER_BATCH) batches.push(spansToAnalyze.slice(i, i + MAX_SPANS_PER_BATCH));
  onProgress?.(`Analyzing ${spansToAnalyze.length} spans in ${batches.length} batch(es)...`);
  let accumulatedSummary = "";
  let lastResult: SchemaComprehension | null = null;
  for (let i = 0; i < batches.length; i++) {
    if (signal?.aborted) throw new Error("Comprehension aborted.");
    onProgress?.(`Processing batch ${i + 1}/${batches.length}...`);
    const messages = buildBatchPrompt(batches[i], i + 1, batches.length, accumulatedSummary || undefined);
    const response = await chatCompletion({ messages, temperature: 0.2, maxTokens: 2048, signal });
    const content = response.message.content.trim();
    let parsed: Partial<SchemaComprehension>;
    try { const jsonMatch = content.match(/\{[\s\S]*\}/); parsed = JSON.parse(jsonMatch ? jsonMatch[0] : content); }
    catch { parsed = { summary: content }; }
    accumulatedSummary = (parsed.summary || "") + (parsed.patterns ? "\n\nPatterns:\n- " + parsed.patterns.join("\n- ") : "");
    lastResult = {
      summary: parsed.summary || "Unable to generate summary.",
      attributeSchema: (parsed.attributeSchema as SchemaComprehension["attributeSchema"]) || {},
      spanCategories: (parsed.spanCategories as SchemaComprehension["spanCategories"]) || buildCategoryCounts(spans),
      patterns: parsed.patterns || [],
      generatedAt: new Date().toISOString(),
      sampledSpanIds: spansToAnalyze.map((s) => s.context.span_id),
    };
  }
  if (!lastResult) throw new Error("Failed to generate comprehension.");
  lastResult.spanCategories = mergeWithComputedCounts(lastResult.spanCategories, spans);
  onProgress?.("Comprehension complete.");
  return lastResult;
}

function buildCategoryCounts(spans: EnrichedSpan[]): Record<string, { count: number; description: string; exampleSpanId: string }> {
  const result: Record<string, { count: number; description: string; exampleSpanId: string }> = {};
  for (const s of spans) { if (!result[s.category]) result[s.category] = { count: 0, description: "", exampleSpanId: s.context.span_id }; result[s.category].count++; }
  return result;
}

function mergeWithComputedCounts(llmCategories: Record<string, { count: number; description: string; exampleSpanId: string }>, spans: EnrichedSpan[]): Record<string, { count: number; description: string; exampleSpanId: string }> {
  const computed = buildCategoryCounts(spans);
  const result: Record<string, { count: number; description: string; exampleSpanId: string }> = {};
  for (const [cat, info] of Object.entries(computed)) { result[cat] = { count: info.count, description: llmCategories[cat]?.description || "", exampleSpanId: info.exampleSpanId }; }
  return result;
}

export async function buildSystemPrompt(comprehension: SchemaComprehension | null, selectedSpan: EnrichedSpan | null): Promise<string> {
  let skillText = "";
  for (const skill of ["error-backtracking", "schema-inspection", "interactive-chat"]) {
    try {
      const content = await loadSkill(skill);
      if (content) skillText += `\n\n--- SKILL: ${skill} ---\n${content}`;
    } catch {}
  }
  const comprehensionText = comprehension
    ? `\n\n--- TRACE SCHEMA UNDERSTANDING ---\n${comprehension.summary}\n\nAttribute namespaces:\n${Object.entries(comprehension.attributeSchema).map(([ns, keys]) => `- ${ns}.*: ${Object.entries(keys).map(([k, d]) => `${k} (${d})`).join("; ")}`).join("\n")}\n\nSpan categories:\n${Object.entries(comprehension.spanCategories).map(([cat, info]) => `- ${cat} (${info.count} spans): ${info.description}`).join("\n")}\n\nNotable patterns:\n${comprehension.patterns.map((p) => `- ${p}`).join("\n")}`
    : "\n\n(No schema comprehension built yet. Use the 'Comprehend trace' button or call trace_summary first.)";
  const selectedSpanText = selectedSpan
    ? `\n\n--- CURRENTLY SELECTED NODE ---\nThe user has selected: ${selectedSpan.name} (span_id: ${selectedSpan.context.span_id}, category: ${selectedSpan.category}, status: ${selectedSpan.status.status_code}, duration: ${selectedSpan.duration_ms}ms).\nWhen the user says "@current", they mean THIS node. Use read_node to get full details before answering.`
    : "\n\n(No node is currently selected. If the user says '@current', ask them to select a node first.)";
  return `You are an AI copilot for OpenTelemetry trace analysis, embedded in a trace visualization tool. You help users understand, debug, and analyze distributed traces — especially those from AI/LLM agent workflows.${skillText}${comprehensionText}${selectedSpanText}

You have access to tools (read_node, grep, list_children, get_path, trace_summary, python_exec, highlight_nodes) that let you inspect the trace data and highlight nodes on the graph. ALWAYS use these tools rather than guessing. When analyzing error causal chains, use highlight_nodes to glow the relevant nodes on the graph so the user can see them visually.

Be concise and lead with the answer. Use code blocks for JSON/data. Cite span IDs (short form) when referring to specific spans.`;
}

async function loadSkill(name: string): Promise<string | null> {
  if (typeof window !== "undefined") return null;
  try {
    const fs = await import("fs/promises");
    const path = await import("path");
    const skillsDir = path.join(process.cwd(), "skills");
    const filePath = path.join(skillsDir, `${name}.md`);
    return await fs.readFile(filePath, "utf-8");
  } catch { return null; }
}
