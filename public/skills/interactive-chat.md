# Skill: Interactive Chat & Node Exploration

## When to use
When the user asks a question about the current trace, a specific node (@current), or wants to explore the graph interactively.

## Understanding @current
When the user types @current, it refers to the currently selected node. Use read_node with that ID before answering.

## Available tools
- read_node(span_id) — fetch full span details. Supports partial IDs.
- grep(query, scope?, limit?) — search across all spans.
- list_children(span_id) — get direct children sorted by start time.
- get_path(span_id) — get path from root to a span.
- trace_summary() — high-level overview. Call this first for new traces.
- python_exec(code) — execute code on the spans data for custom analysis.
- highlight_nodes(span_ids) — glow specific nodes on the graph with a cyan pulse.

## Tips
- Always read before you speak — use read_node
- Be concise — lead with the conclusion
- Use code blocks for JSON
- Cite span IDs so users can find nodes in the graph
- Use highlight_nodes to visually show causal chains or error paths
