import { NextRequest } from "next/server";
import { chatCompletion, chatCompletionStream, type ChatMessage, type ChatResponse } from "@/lib/llm/client";
import { getToolDefinitions, executeTool, type ToolContext } from "@/lib/llm/tools";
import { buildSystemPrompt, type SchemaComprehension } from "@/lib/llm/comprehension";
import type { EnrichedSpan } from "@/lib/trace-types";
import { enrichSpans } from "@/lib/trace-parser";

export const runtime = "nodejs";
export const maxDuration = 300;

interface ChatRequestBody {
  messages: Array<{ role: string; content: string }>;
  traceSpans?: unknown[];
  selectedSpanId?: string | null;
  comprehension?: SchemaComprehension | null;
  stream?: boolean;
  maxIterations?: number;
  forceAnswer?: boolean;
  /** If set, this slash command's instruction is prepended to the user's message */
  slashCommandInstruction?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body: ChatRequestBody = await req.json();
    if (!body.messages || !Array.isArray(body.messages)) {
      return Response.json({ error: "messages array required" }, { status: 400 });
    }
    let enrichedSpans: EnrichedSpan[] = [];
    if (body.traceSpans && Array.isArray(body.traceSpans)) {
      try { enrichedSpans = enrichSpans(body.traceSpans as Parameters<typeof enrichSpans>[0]); } catch (e) { console.error("Failed to enrich spans:", e); }
    }
    const selectedSpan = body.selectedSpanId ? enrichedSpans.find((s) => s.context.span_id === body.selectedSpanId) || null : null;
    const systemPrompt = await buildSystemPrompt(body.comprehension || null, selectedSpan);
    // If a slash command instruction is provided, prepend it to the last user message
    const mappedMessages = body.messages.map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
    if (body.slashCommandInstruction && mappedMessages.length > 0) {
      const lastIdx = mappedMessages.length - 1;
      if (mappedMessages[lastIdx].role === "user") {
        mappedMessages[lastIdx] = {
          ...mappedMessages[lastIdx],
          content: `[Instruction: ${body.slashCommandInstruction}]\n\nUser query: ${mappedMessages[lastIdx].content}`,
        };
      }
    }
    const messages: ChatMessage[] = [{ role: "system", content: systemPrompt }, ...mappedMessages];
    const toolCtx: ToolContext = { spans: enrichedSpans, selectedSpanId: body.selectedSpanId || null };
    const tools = getToolDefinitions();
    const MAX_ITERATIONS = body.maxIterations ?? 8;
    const FORCE_ANSWER = body.forceAnswer === true;
    const conversationLog: Array<{ role: string; content: string; tool_calls?: unknown; tool_results?: unknown }> = [];
    let iterations = 0;
    let hitLimit = false;

    if (body.stream) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const send = (event: string, data: unknown) => { controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); };
          try {
            if (FORCE_ANSWER) {
              iterations = 1;
              send("stream_start", { iterations, forced: true });
              let fullContent = "";
              try {
                for await (const token of chatCompletionStream({ messages, temperature: 0.3, signal: req.signal })) {
                  if (req.signal.aborted) break;
                  fullContent += token;
                  controller.enqueue(encoder.encode(`event: token\ndata: ${JSON.stringify(token)}\n\n`));
                }
                conversationLog.push({ role: "assistant", content: fullContent });
                send("stream_end", { content: fullContent, iterations, log: conversationLog, forced: true });
              } catch (e) { send("error", { message: (e as Error).message }); }
              controller.close(); return;
            }
            while (iterations < MAX_ITERATIONS) {
              if (req.signal.aborted) { send("aborted", { iterations }); break; }
              iterations++;
              const response: ChatResponse = await chatCompletion({ messages, tools, signal: req.signal });
              if (response.message.tool_calls && response.message.tool_calls.length > 0) {
                messages.push(response.message);
                conversationLog.push({ role: "assistant", content: response.message.content || "(calling tools...)", tool_calls: response.message.tool_calls.map((tc) => ({ name: tc.function.name, args: tc.function.arguments })) });
                send("tool_calls", { tools: response.message.tool_calls.map((tc) => ({ name: tc.function.name, args: tc.function.arguments })), iteration: iterations, maxIterations: MAX_ITERATIONS });
                for (const toolCall of response.message.tool_calls) {
                  if (req.signal.aborted) break;
                  let args: Record<string, unknown> = {};
                  try { args = JSON.parse(toolCall.function.arguments); } catch { args = {}; }
                  const result = executeTool(toolCall.function.name, toolCtx, args);
                  const truncatedOutput = result.output.slice(0, 4000);
                  conversationLog.push({ role: "tool", content: truncatedOutput, tool_results: { name: toolCall.function.name, success: result.success } });
                  send("tool_result", { name: toolCall.function.name, success: result.success, output: truncatedOutput.slice(0, 500), highlightNodes: result.highlightNodes, artifact: result.data });
                  messages.push({ role: "tool", content: truncatedOutput, tool_call_id: toolCall.id, name: toolCall.function.name });
                }
                if (req.signal.aborted) { send("aborted", { iterations }); break; }
                if (iterations >= MAX_ITERATIONS) { hitLimit = true; send("limit_reached", { iterations, maxIterations: MAX_ITERATIONS, log: conversationLog }); break; }
                continue;
              }
              send("stream_start", { iterations });
              let fullContent = "";
              try {
                if (response.message.content) {
                  fullContent = response.message.content;
                  const chunkSize = 3;
                  for (let i = 0; i < fullContent.length; i += chunkSize) {
                    if (req.signal.aborted) break;
                    controller.enqueue(encoder.encode(`event: token\ndata: ${JSON.stringify(fullContent.slice(i, i + chunkSize))}\n\n`));
                    await new Promise((r) => setTimeout(r, 8));
                  }
                } else {
                  for await (const token of chatCompletionStream({ messages, temperature: 0.3, signal: req.signal })) {
                    if (req.signal.aborted) break;
                    fullContent += token;
                    controller.enqueue(encoder.encode(`event: token\ndata: ${JSON.stringify(token)}\n\n`));
                  }
                }
                conversationLog.push({ role: "assistant", content: fullContent });
                send("stream_end", { content: fullContent, iterations, log: conversationLog });
              } catch (e) { send("error", { message: (e as Error).message }); }
              break;
            }
            if (!hitLimit && iterations >= MAX_ITERATIONS && !req.signal.aborted) {
              send("limit_reached", { iterations, maxIterations: MAX_ITERATIONS, log: conversationLog });
            }
            controller.close();
          } catch (e) {
            send("error", { message: (e as Error).message || "Internal server error" });
            controller.close();
          }
        },
      });
      return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
    }

    // Non-streaming path
    let finalContent = "";
    while (iterations < MAX_ITERATIONS) {
      iterations++;
      const response: ChatResponse = await chatCompletion({ messages, tools });
      if (response.message.tool_calls && response.message.tool_calls.length > 0) {
        messages.push(response.message);
        conversationLog.push({ role: "assistant", content: response.message.content || "(calling tools...)", tool_calls: response.message.tool_calls.map((tc) => ({ name: tc.function.name, args: tc.function.arguments })) });
        for (const toolCall of response.message.tool_calls) {
          let args: Record<string, unknown> = {};
          try { args = JSON.parse(toolCall.function.arguments); } catch { args = {}; }
          const result = executeTool(toolCall.function.name, toolCtx, args);
          conversationLog.push({ role: "tool", content: result.output.slice(0, 4000), tool_results: { name: toolCall.function.name, success: result.success } });
          messages.push({ role: "tool", content: result.output.slice(0, 4000), tool_call_id: toolCall.id, name: toolCall.function.name });
        }
        continue;
      }
      finalContent = response.message.content;
      conversationLog.push({ role: "assistant", content: finalContent });
      break;
    }
    if (iterations >= MAX_ITERATIONS) finalContent = finalContent || "(agent reached max tool-calling iterations)";
    return Response.json({ content: finalContent, log: conversationLog, iterations });
  } catch (e) {
    console.error("Chat API error:", e);
    return Response.json({ error: (e as Error).message || "Internal server error" }, { status: 500 });
  }
}
