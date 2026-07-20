"use client";

import { useMemo, useState } from "react";
import type { EnrichedSpan } from "@/lib/trace-types";
import { formatMs, formatTimestamp, tryPrettyJson } from "@/lib/trace-parser";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { JsonViewer } from "./json-viewer";
import { FormattedTextBlock } from "./formatted-text-block";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  Hash,
  Link2,
  Activity,
  FileJson,
  Layers,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

interface SpanDetailProps {
  span: EnrichedSpan | null;
  allSpans: EnrichedSpan[];
  onSelectSpan: (id: string) => void;
  onDeselect?: () => void;
}

export function SpanDetail({ span, allSpans, onSelectSpan, onDeselect }: SpanDetailProps) {
  const { toast } = useToast();
  const [tab, setTab] = useState("overview");

  const parent = useMemo(() => {
    if (!span?.parent_id) return null;
    return allSpans.find((s) => s.context.span_id === span.parent_id) || null;
  }, [span, allSpans]);

  const children = useMemo(() => span?.children || [], [span]);

  // Group attributes by namespace (declared before early return so hooks order is stable)
  const grouped = useMemo(() => {
    const groups: Record<string, [string, unknown][]> = {};
    if (!span) return groups;
    for (const [k, v] of Object.entries(span.attributes)) {
      const ns = k.split(".")[0];
      if (!groups[ns]) groups[ns] = [];
      groups[ns].push([k, v]);
    }
    return groups;
  }, [span]);

  if (!span) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground text-sm p-8 text-center">
        <div className="max-w-xs">
          <FileJson className="h-10 w-10 mx-auto mb-3 opacity-30" />
          <p>Select a node in the graph to inspect its full content here.</p>
          <p className="text-xs mt-2 opacity-70">
            You can expand/collapse any key. JSON-encoded string values are detected and pretty-printed automatically.
          </p>
        </div>
      </div>
    );
  }

  const copySpan = () => {
    navigator.clipboard.writeText(JSON.stringify(span, null, 2));
    toast({ title: "Copied", description: "Full span JSON copied to clipboard" });
  };

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Header — shrink-0 + max-h so it doesn't push tabs off-screen */}
      <div className="border-b border-border p-3 bg-card/50 shrink-0 max-h-[45%] overflow-auto min-w-0">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="min-w-0 flex-1">
            <h3 className="font-mono text-sm font-semibold text-foreground truncate">
              {span.name}
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {span.shortLabel} · depth {span.depth} · {span.kind}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="sm" className="h-7 px-2" onClick={copySpan}>
              <Copy className="h-3 w-3 mr-1" />
              JSON
            </Button>
            {onDeselect && (
              <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={onDeselect} title="Deselect (Esc)">
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge
            variant="outline"
            className={
              span.status.status_code === "ERROR"
                ? "border-red-500 text-red-600 dark:text-red-400"
                : span.status.status_code === "OK"
                ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
                : "text-muted-foreground"
            }
          >
            {span.status.status_code === "ERROR" ? (
              <AlertCircle className="h-3 w-3 mr-1" />
            ) : span.status.status_code === "OK" ? (
              <CheckCircle2 className="h-3 w-3 mr-1" />
            ) : null}
            {span.status.status_code}
          </Badge>
          <Badge variant="secondary" className="text-[10px]">
            <Layers className="h-3 w-3 mr-1" />
            {span.category}
          </Badge>
          <Badge variant="outline" className="text-[10px]">
            <Clock className="h-3 w-3 mr-1" />
            {formatMs(span.duration_ms)}
          </Badge>
          {span.isLLMCall && (
            <Badge variant="outline" className="text-[10px] border-amber-500 text-amber-600 dark:text-amber-400">
              <Activity className="h-3 w-3 mr-1" />
              LLM call
            </Badge>
          )}
        </div>
        {span.status.description && (
          <FormattedTextBlock text={span.status.description} label="Error description" variant="error" maxHeight="max-h-48" />
        )}
      </div>

      <Tabs value={tab} onValueChange={setTab} className="flex-1 flex flex-col min-h-0">
        <TabsList className="mx-3 mt-2 grid grid-cols-4 h-9">
          <TabsTrigger value="overview" className="text-xs">Overview</TabsTrigger>
          <TabsTrigger value="attributes" className="text-xs">Attributes</TabsTrigger>
          <TabsTrigger value="raw" className="text-xs">Raw JSON</TabsTrigger>
          <TabsTrigger value="relations" className="text-xs">Relations</TabsTrigger>
        </TabsList>

        {/* Use a plain div with overflow-auto instead of Radix ScrollArea
            because Radix ScrollArea is vertical-only and clips wide content
            like long JSON strings. This div scrolls both directions. */}
        <div className="flex-1 min-h-0 overflow-auto">
          <div className="p-3 min-w-0">
            <TabsContent value="overview" className="mt-0 space-y-2">
              <DetailRow icon={<Hash className="h-3 w-3" />} label="span_id" value={span.context.span_id} mono />
              <DetailRow icon={<Link2 className="h-3 w-3" />} label="trace_id" value={span.context.trace_id} mono />
              <DetailRow icon={<Link2 className="h-3 w-3" />} label="parent_id" value={span.parent_id ?? "(root)"} mono />
              <DetailRow
                icon={<Clock className="h-3 w-3" />}
                label="started"
                value={formatTimestamp(span.start_ms)}
              />
              <DetailRow
                icon={<Clock className="h-3 w-3" />}
                label="ended"
                value={formatTimestamp(span.end_ms)}
              />
              <DetailRow
                icon={<Clock className="h-3 w-3" />}
                label="duration"
                value={formatMs(span.duration_ms)}
              />
              <DetailRow icon={<Layers className="h-3 w-3" />} label="kind" value={span.kind} />
              <DetailRow
                icon={<Layers className="h-3 w-3" />}
                label="service"
                value={span.resource.attributes["service.name"] || "?"}
              />
              <DetailRow
                icon={<Layers className="h-3 w-3" />}
                label="sdk"
                value={`${span.resource.attributes["telemetry.sdk.language"] || "?"} / ${span.resource.attributes["telemetry.sdk.version"] || "?"}`}
              />

              {/* Highlighted GenAI attributes */}
              {span.isLLMCall && (
                <div className="mt-3 pt-2 border-t border-border">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">
                    LLM summary
                  </div>
                  <LlmSummary span={span} />
                </div>
              )}

              {/* Benchmark grading summary for root */}
              {span.category === "root" && (
                <div className="mt-3 pt-2 border-t border-border">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">
                    Benchmark grading
                  </div>
                  <RootGrading span={span} />
                </div>
              )}

              {/* Failure info for agent run */}
              {span.category === "agent_run" && span.isError && (
                <div className="mt-3 pt-2 border-t border-border">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">
                    Failure analysis
                  </div>
                  <div className="text-[11px] font-mono space-y-1">
                    <div>
                      <span className="text-muted-foreground">failure_count: </span>
                      <span className="text-red-500 font-semibold">
                        {String(span.attributes["gaia.failure_count"] ?? "?")}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">failure_types: </span>
                      <span className="text-red-500 font-semibold">
                        {String(span.attributes["gaia.failure_types"] ?? "?")}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </TabsContent>

            <TabsContent value="attributes" className="mt-0">
              <div className="space-y-3">
                {Object.entries(grouped).map(([ns, entries]) => (
                  <div key={ns}>
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 font-semibold">
                      {ns} ({entries.length})
                    </div>
                    <div className="rounded-md border border-border/60 bg-muted/20">
                      <JsonViewer
                        data={Object.fromEntries(entries)}
                        name={ns}
                        initialExpandedDepth={1}
                      />
                    </div>
                  </div>
                ))}
                {Object.keys(grouped).length === 0 && (
                  <div className="text-xs text-muted-foreground italic">No attributes</div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="raw" className="mt-0">
              <pre
                className="text-[11px] font-mono whitespace-pre-wrap break-words p-2 rounded-md bg-muted/40 border border-border/50 overflow-auto max-h-[60vh] min-w-0"
                style={{ overflowWrap: "anywhere" }}
              >
                {prettyPrintForDisplay(span)}
              </pre>
            </TabsContent>

            <TabsContent value="relations" className="mt-0 space-y-3">
              {parent ? (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 font-semibold">
                    Parent
                  </div>
                  <button
                    onClick={() => onSelectSpan(parent.context.span_id)}
                    className="w-full text-left p-2 rounded-md border border-border/60 hover:bg-muted/40 transition-colors"
                  >
                    <div className="font-mono text-xs font-semibold truncate">{parent.name}</div>
                    <div className="text-[10px] text-muted-foreground">{parent.shortLabel}</div>
                  </button>
                </div>
              ) : (
                <div className="text-[10px] text-muted-foreground italic">Root span (no parent)</div>
              )}

              <div>
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 font-semibold">
                  Children ({children.length})
                </div>
                {children.length === 0 ? (
                  <div className="text-[10px] text-muted-foreground italic">No children (leaf span)</div>
                ) : (
                  <div className="space-y-1">
                    {children.map((c) => (
                      <button
                        key={c.context.span_id}
                        onClick={() => onSelectSpan(c.context.span_id)}
                        className={`w-full text-left p-2 rounded-md border hover:bg-muted/40 transition-colors ${
                          c.isError
                            ? "border-red-500/50 bg-red-50/30 dark:bg-red-950/10"
                            : "border-border/60"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold truncate">{c.name}</span>
                          <span className="text-[10px] text-muted-foreground shrink-0">
                            {formatMs(c.duration_ms)}
                          </span>
                        </div>
                        <div className="text-[10px] text-muted-foreground">{c.shortLabel}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {span.events.length > 0 && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 font-semibold">
                    Events ({span.events.length})
                  </div>
                  <JsonViewer data={span.events} initialExpandedDepth={1} />
                </div>
              )}

              {span.links.length > 0 && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 font-semibold">
                    Links ({span.links.length})
                  </div>
                  <JsonViewer data={span.links} initialExpandedDepth={1} />
                </div>
              )}
            </TabsContent>
          </div>
        </div>
      </Tabs>
    </div>
  );
}

function DetailRow({
  icon,
  label,
  value,
  mono,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start gap-2 text-xs">
      <span className="text-muted-foreground mt-0.5 shrink-0">{icon}</span>
      <span className="text-muted-foreground w-20 shrink-0">{label}:</span>
      <span
        className={`text-foreground break-all ${mono ? "font-mono text-[11px]" : ""}`}
      >
        {value}
      </span>
    </div>
  );
}

function LlmSummary({ span }: { span: EnrichedSpan }) {
  const a = span.attributes;
  const inputT = a["gen_ai.usage.input_tokens"];
  const outputT = a["gen_ai.usage.output_tokens"];
  const totalT = a["gen_ai.usage.total_tokens"];
  const model = a["traceloop.association.properties.ls_model_name"] || a["gen_ai.request.model"];
  const temp = a["gen_ai.request.temperature"];
  const finish = a["gen_ai.response.finish_reasons"];

  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono">
      <Field label="model" value={String(model ?? "?")} />
      <Field label="temp" value={String(temp ?? "?")} />
      <Field label="in_tok" value={String(inputT ?? "-")} />
      <Field label="out_tok" value={String(outputT ?? "-")} />
      <Field label="total_tok" value={String(totalT ?? "-")} />
      <Field
        label="finish"
        value={Array.isArray(finish) ? finish.join(",") : String(finish ?? "-")}
        warn={Array.isArray(finish) && finish.includes("content_filter")}
      />
    </div>
  );
}

function RootGrading({ span }: { span: EnrichedSpan }) {
  const a = span.attributes;
  const expected = a["gen_ai.task.expected"];
  const output = a["gen_ai.task.output"];
  const rating = a["gen_ai.task.feedback.rating"];
  const regex = a["gen_ai.task.expected_regex"];

  return (
    <div className="space-y-1.5 text-[11px] font-mono">
      <Field label="task_id" value={String(a["gen_ai.task.id"] ?? "?")} />
      <Field label="requester" value={String(a["gen_ai.task.requester_id"] ?? "?")} />
      <Field label="expected" value={String(expected ?? "?")} />
      <Field label="output" value={String(output ?? "?")} warn={output && output !== expected} />
      <Field label="rating" value={String(rating ?? "-")} warn={rating === 0} />
      <Field label="feedback_src" value={String(a["gen_ai.task.feedback.source.type"] ?? "?")} />
      <Field label="expected_regex" value={String(regex ?? "-")} />
    </div>
  );
}

function Field({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex items-baseline gap-1.5 min-w-0">
      <span className="text-muted-foreground shrink-0">{label}:</span>
      <span
        className={`break-all ${
          warn ? "text-red-500 font-semibold" : "text-foreground"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

// Pretty-print a span for the Raw JSON tab. Uses our custom pretty-printer
// (via tryPrettyJson) so newlines inside string values render as real breaks.
function prettyPrintForDisplay(span: EnrichedSpan): string {
  // tryPrettyJson expects a string; stringify first then re-parse with our
  // custom printer so we keep real newlines in nested strings.
  const stringified = JSON.stringify(span);
  const pretty = tryPrettyJson(stringified);
  return pretty ?? JSON.stringify(span, null, 2);
}
