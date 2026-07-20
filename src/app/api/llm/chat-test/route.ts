// Test endpoint that returns a canned markdown response (no LLM needed)
import { NextRequest } from "next/server";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const userMessage = body.messages?.[body.messages.length - 1]?.content || "";

  const markdownResponse = `## Root cause analysis

**Symptom:** The agent failed to parse the intent classification response.

**Origin:** \`gaia_agent.parse_intent\` — the JSON parser received an empty string.

**Causal chain:**
1. \`ChatLiteLLM.chat\` (intent classification) → LLM returned \`finish_reason: content_filter\` with only 8 output tokens
2. \`gaia_agent.parse_intent\` → attempted \`json.loads("")\` → threw \`Expecting value: line 1 column 1 (char 0)\`
3. \`gaia_agent.run\` → caught the error, set \`failure_types: plan_abandoned\`

**Underlying cause:** The LiteLLM proxy's content filter flagged the reversed-text prompt and refused to produce a response, which cascaded into a JSON parse error upstream.

**Evidence:**
- \`gen_ai.response.finish_reasons: ["content_filter"]\` on all 3 LLM calls
- \`gen_ai.usage.output_tokens: 8\` (nearly empty response)
- Error description: \`Expecting value: line 1 column 1 (char 0)\`
- \`gaia.failure_types: "plan_abandoned"\` on the root agent span

**Suggested fix:**
\`\`\`python
# Detect reversed text and skip LLM classification
if is_reversed(query):
    intent = {"task_type": "unknown", "expected_format": "other"}
else:
    intent = await classify_intent(query)
\`\`\`

**Span summary:**

| Span | Status | Duration | Category |
|------|--------|----------|----------|
| experiment_query | UNSET | 17.45s | root |
| gaia_agent.run | **ERROR** | 15.60s | agent_run |
| parse_intent | **ERROR** | 2.37s | node |
| ChatLiteLLM.chat (×3) | UNSET | ~2.3s each | llm_call |

> **Note:** All three LLM calls had \`finish_reason: content_filter\`, indicating the upstream proxy blocked the prompt uniformly.

You asked: "${userMessage.slice(0, 100)}"`;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      // Simulate trace_summary call
      controller.enqueue(encoder.encode(`event: tool_calls\ndata: ${JSON.stringify({ tools: [{ name: "trace_summary", args: "{}" }] })}\n\n`));
      await new Promise((r) => setTimeout(r, 300));
      controller.enqueue(encoder.encode(`event: tool_result\ndata: ${JSON.stringify({ name: "trace_summary", success: true, output: '{ "totalSpans": 14, "errors": 2, "llmCalls": 3 }' })}\n\n`));
      await new Promise((r) => setTimeout(r, 200));

      // Simulate highlight_nodes call — creates an artifact
      controller.enqueue(encoder.encode(`event: tool_calls\ndata: ${JSON.stringify({ tools: [{ name: "highlight_nodes", args: '{"span_ids":["0xf7020e40c211bb88","0x72fbabd7ddcaf8af","0x70040902f1d714f1"], "title":"Error causal chain"}' }] })}\n\n`));
      await new Promise((r) => setTimeout(r, 300));
      controller.enqueue(encoder.encode(`event: tool_result\ndata: ${JSON.stringify({ name: "highlight_nodes", success: true, output: "Created highlight artifact 'Error causal chain' with 3 nodes.", artifact: { type: "highlight_artifact", title: "Error causal chain", color: "#06b6d4", nodeIds: ["0xf7020e40c211bb88","0x72fbabd7ddcaf8af","0x70040902f1d714f1"], nodeCount: 3 } })}\n\n`));
      await new Promise((r) => setTimeout(r, 200));

      controller.enqueue(encoder.encode(`event: stream_start\ndata: ${JSON.stringify({ iterations: 1 })}\n\n`));
      const chunkSize = 4;
      for (let i = 0; i < markdownResponse.length; i += chunkSize) {
        controller.enqueue(encoder.encode(`event: token\ndata: ${JSON.stringify(markdownResponse.slice(i, i + chunkSize))}\n\n`));
        await new Promise((r) => setTimeout(r, 15));
      }
      controller.enqueue(encoder.encode(`event: stream_end\ndata: ${JSON.stringify({ content: markdownResponse, log: [{ role: "assistant", content: markdownResponse }] })}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
}
