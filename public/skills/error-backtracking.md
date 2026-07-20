# Skill: Error Backtracking

## When to use
Use this skill when the user asks about the root cause of an error in a trace, when they mention @current on an error node, or when you see error spans (red nodes) in the graph.

## Procedure
1. Start from the error span — use read_node to get details
2. Walk up the parent chain using get_path — did the parent cause or propagate the error?
3. Walk down into children using list_children — find the last successful child before failure
4. Use grep to search for related error signals across all spans
5. Synthesize: what went wrong, where it originated, why it happened, how it propagated

## Output format
## Root cause analysis
**Symptom:** <what the user observed>
**Origin:** <span where failure started>
**Causal chain:** 1. <span A> 2. <span B> 3. <span C>
**Underlying cause:** <fundamental reason>
**Evidence:** <specific attribute values>
**Suggested fix:** <actionable recommendation>

## Tips
- Don't stop at the first error span — the visible error is often a consequence
- Look for content_filter finish reasons on LLM calls
- Look for empty/null outputs on tool calls — these cascade into parse errors
- Use highlight_nodes to glow the causal chain on the graph
