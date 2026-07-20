# Skill: Schema Inspection & Insights

## When to use
When the user loads a new trace and asks "what is this?" or "explain this trace"

## Procedure
1. Call trace_summary first to get counts, categories, and attribute namespaces
2. Identify the root span — find the span with parent_id: null
3. Map the span tree — depth, total spans, branching factor
4. Catalog span categories — root, agent, workflow, task, node, llm_call, tool_call
5. Identify attribute schemas — group by namespace (gen_ai.*, traceloop.*, etc.)
6. Surface insights — errors, timing anomalies, token usage, retry patterns

## Tips
- Start broad, then narrow
- Use the comprehension summary if available
- Flag anomalies explicitly
