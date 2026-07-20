// LLM client — calls any OpenAI-compatible /v1/chat/completions endpoint.
import { getLLMConfig, type LLMConfig } from "./config";

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatRequest {
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  signal?: AbortSignal;
}

export interface ChatResponse {
  message: ChatMessage;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  raw?: unknown;
}

export async function chatCompletion(req: ChatRequest, configOverride?: Partial<LLMConfig>): Promise<ChatResponse> {
  const config = { ...getLLMConfig(), ...configOverride };
  const body: Record<string, unknown> = {
    model: config.model,
    messages: req.messages.map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
      ...(m.name ? { name: m.name } : {}),
      ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
    })),
    temperature: req.temperature ?? config.temperature ?? 0.3,
    max_tokens: req.maxTokens ?? config.maxTokens ?? 4096,
  };
  if (req.tools && req.tools.length > 0) {
    body.tools = req.tools;
    body.tool_choice = "auto";
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${config.apiKey}`,
  };
  if (config.organization) headers["OpenAI-Organization"] = config.organization;
  const url = `${config.endpoint.replace(/\/$/, "")}/chat/completions`;
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: req.signal });
  } catch (e) {
    throw new Error(`LLM request failed: ${(e as Error).message}. Check endpoint: ${config.endpoint}`);
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`LLM error ${res.status}: ${errText.slice(0, 500)}`);
  }
  const data = await res.json();
  const choice = data.choices?.[0];
  if (!choice) throw new Error("LLM returned no choices");
  return {
    message: {
      role: choice.message.role || "assistant",
      content: choice.message.content || "",
      tool_calls: choice.message.tool_calls,
    },
    usage: data.usage ? { prompt_tokens: data.usage.prompt_tokens, completion_tokens: data.usage.completion_tokens, total_tokens: data.usage.total_tokens } : undefined,
    raw: data,
  };
}

export async function* chatCompletionStream(req: ChatRequest, configOverride?: Partial<LLMConfig>): AsyncGenerator<string, void, unknown> {
  const config = { ...getLLMConfig(), ...configOverride };
  const body: Record<string, unknown> = {
    model: config.model,
    messages: req.messages.map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
      ...(m.name ? { name: m.name } : {}),
      ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
    })),
    temperature: req.temperature ?? config.temperature ?? 0.3,
    max_tokens: req.maxTokens ?? config.maxTokens ?? 4096,
    stream: true,
  };
  if (req.tools && req.tools.length > 0) { body.tools = req.tools; body.tool_choice = "auto"; }
  const headers: Record<string, string> = { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}`, Accept: "text/event-stream" };
  if (config.organization) headers["OpenAI-Organization"] = config.organization;
  const url = `${config.endpoint.replace(/\/$/, "")}/chat/completions`;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: req.signal });
  if (!res.ok) { const errText = await res.text().catch(() => ""); throw new Error(`LLM stream error ${res.status}: ${errText.slice(0, 500)}`); }
  if (!res.body) throw new Error("No response body");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") return;
      try { const json = JSON.parse(payload); const delta = json.choices?.[0]?.delta?.content; if (delta) yield delta; } catch {}
    }
  }
}
