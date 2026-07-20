// Skill definitions embedded directly in source code.
// This ensures skills are always available regardless of filesystem layout,
// download mechanism, or production build configuration.

export const SKILLS: Record<string, string> = {
  "error-backtracking": `# Skill: Error Backtracking

## When to use
Use this skill when the user asks about the **root cause** of an error in a trace, when they mention \`@current\` on an error node, or when you see error spans (red nodes) in the graph.

## Procedure
1. Start from the error span — use \`read_node\` to get details
2. Walk up the parent chain using \`get_path\` — did the parent cause or propagate the error?
3. Walk down into children using \`list_children\` — find the last successful child before failure
4. Use \`grep\` to search for related error signals across all spans
5. Synthesize: what went wrong, where it originated, why it happened, how it propagated

## Output format
\`\`\`
## Root cause analysis
**Symptom:** <what the user observed>
**Origin:** <span where failure started>
**Causal chain:**
1. <span A> → <what it did>
2. <span B> → <what went wrong>
3. <span C> → <how failure manifested>
**Underlying cause:** <fundamental reason>
**Evidence:** <specific attribute values>
**Suggested fix:** <actionable recommendation>
\`\`\`

## Tips
- **Don't stop at the first error span.** The visible error is often a *consequence*.
- **Look for \`content_filter\` finish reasons** on LLM calls.
- **Look for empty/null outputs** on tool calls — these cascade into parse errors.
- **Use \`highlight_nodes\`** to glow the causal chain on the graph so the user can see it visually.`,

  "schema-inspection": `# Skill: Schema Inspection & Insights

## When to use
When the user loads a new trace and asks "what is this?" or "explain this trace", or when you need to build a mental model of an unfamiliar trace format.

## Procedure
1. **Call \`trace_summary\`** first to get counts, categories, and attribute namespaces.
2. **Identify the root span** — find the span with \`parent_id: null\`.
3. **Map the span tree** — depth, total spans, branching factor.
4. **Catalog span categories** — root, agent, workflow, task, node, llm_call, tool_call.
5. **Identify attribute schemas** — group by namespace (gen_ai.*, traceloop.*, etc.).
6. **Surface insights** — errors, timing anomalies, token usage, retry patterns, content filtering.

## Tips
- **Start broad, then narrow.** Don't dive into a single span before understanding the tree shape.
- **Use the comprehension summary if available.** Saves tokens.
- **Flag anomalies explicitly.** Users miss spans that took 30x longer than siblings.`,

  "interactive-chat": `# Skill: Interactive Chat & Node Exploration

## When to use
When the user asks a question about the current trace, a specific node (\`@current\`), or wants to explore the graph interactively.

## Understanding \`@current\`
When the user types \`@current\`, it refers to the **currently selected node**. The frontend injects the selected span's ID. Use \`read_node\` with that ID before answering.

## Available tools
- \`read_node(span_id)\` — fetch full span details. Supports partial IDs.
- \`grep(query, scope?, limit?)\` — search across all spans.
- \`list_children(span_id)\` — get direct children sorted by start time.
- \`get_path(span_id)\` — get path from root to a span.
- \`trace_summary()\` — high-level overview. Call this first for new traces.
- \`python_exec(code)\` — execute code on the spans data for custom analysis.
- \`highlight_nodes(span_ids)\` — glow specific nodes on the graph with a cyan pulse. Use this to show causal chains, error paths, or any relevant subset of nodes.

## Tips
- **Always read before you speak.** Never guess — use \`read_node\`.
- **Be concise.** Lead with the conclusion, then evidence.
- **Use code blocks for JSON.** Wrap in \`\`\`json fences.
- **Cite span IDs.** Include short form so users can find nodes in the graph.
- **Use \`highlight_nodes\`** to visually show the user which nodes matter.`,
};

/** Get a skill by name. Returns the markdown content or null if not found. */
export function getSkill(name: string): string | null {
  return SKILLS[name] || null;
}

/** Get all skill names. */
export function getSkillNames(): string[] {
  return Object.keys(SKILLS);
}
