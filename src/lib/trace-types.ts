// Types for OpenTelemetry trace spans (GenAI/OpenLLMetry style)

export type SpanKind = "SpanKind.CLIENT" | "SpanKind.INTERNAL" | "SpanKind.SERVER" | "SpanKind.PRODUCER" | "SpanKind.CONSUMER" | string;

export type StatusCode = "UNSET" | "OK" | "ERROR";

export interface SpanStatus {
  status_code: StatusCode;
  description?: string;
}

export interface SpanContext {
  trace_id: string;
  span_id: string;
  trace_state?: string;
}

export interface ResourceAttributes {
  "telemetry.sdk.language"?: string;
  "telemetry.sdk.name"?: string;
  "telemetry.sdk.version"?: string;
  "service.name"?: string;
  [k: string]: unknown;
}

export interface Resource {
  attributes: ResourceAttributes;
  schema_url?: string;
}

export interface SpanEvent {
  name: string;
  timestamp?: string;
  attributes?: Record<string, unknown>;
}

export interface SpanLink {
  context?: SpanContext;
  attributes?: Record<string, unknown>;
}

export interface TraceSpan {
  name: string;
  context: SpanContext;
  kind: SpanKind;
  parent_id: string | null;
  start_time: string;
  end_time: string;
  status: SpanStatus;
  attributes: Record<string, unknown>;
  events: SpanEvent[];
  links: SpanLink[];
  resource: Resource;
}

// Derived/enriched span used internally by the UI
export interface EnrichedSpan extends TraceSpan {
  // Calculated fields
  duration_ms: number;
  start_ms: number; // epoch ms
  end_ms: number; // epoch ms
  children: EnrichedSpan[];
  depth: number;
  // Classification helpers
  category: SpanCategory;
  isError: boolean;
  isLLMCall: boolean;
  isRoot: boolean;
  shortLabel: string;
}

export type SpanCategory =
  | "root" // top-level benchmark/experiment span
  | "agent_run" // gaia_agent.run or similar
  | "workflow" // LangGraph.workflow
  | "invoke_agent" // invoke_agent
  | "task" // execute_task
  | "node" // gaia_agent.<node>
  | "llm_call" // ChatLiteLLM.chat
  | "tool_call"
  | "other";

// Timeline phase for a span at a given timestamp
export type TimelinePhase = "not_started" | "active" | "active_error" | "completed" | "completed_error";
