"use client";

import { useState } from "react";
import { ChevronRight, Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { tryPrettyJson } from "@/lib/trace-parser";
import { useToast } from "@/hooks/use-toast";

interface JsonViewerProps {
  data: unknown;
  name?: string;
  initialExpandedDepth?: number;
}

const INDENT = 14;
// Keys longer than this trigger a stacked layout (key on top, value indented below)
// to prevent the key from squeezing the value into a tiny column.
const LONG_KEY_THRESHOLD = 28;

function classifyValue(value: unknown): string {
  if (value === null) return "text-muted-foreground";
  if (typeof value === "string") return "text-emerald-600 dark:text-emerald-400";
  if (typeof value === "number") return "text-amber-600 dark:text-amber-400";
  if (typeof value === "boolean") return "text-purple-600 dark:text-purple-400";
  return "text-foreground";
}

function isExpandable(value: unknown): boolean {
  return typeof value === "object" && value !== null && Object.keys(value as object).length > 0;
}

interface TreeNodeProps {
  name: string | null;
  value: unknown;
  depth: number;
  initialExpandedDepth: number;
  path: string;
}

function TreeNode({ name, value, depth, initialExpandedDepth, path }: TreeNodeProps) {
  const expandable = isExpandable(value);
  const [expanded, setExpanded] = useState(depth < initialExpandedDepth);
  // Determine if this key is long enough to warrant a stacked layout
  const isLongKey = name !== null && name.length > LONG_KEY_THRESHOLD;

  if (!expandable) {
    let display: React.ReactNode;
    if (typeof value === "string") {
      const pretty = tryPrettyJson(value);
      if (pretty) {
        return (
          <StringifiedJsonLeaf
            name={name}
            raw={value}
            pretty={pretty}
            depth={depth}
            path={path}
          />
        );
      }
      const multiline = value.includes("\n");
      display = multiline ? (
        <pre
          className="m-0 whitespace-pre-wrap break-words font-mono text-[12px] text-emerald-600 dark:text-emerald-400 min-w-0"
          style={{ overflowWrap: "anywhere" }}
        >
          {value}
        </pre>
      ) : (
        // Use break-all + overflow-wrap so very long unbreakable strings (like
        // UUIDs, base64, long file paths) wrap inside the panel instead of
        // overflowing horizontally.
        <span className={classifyValue(value)} style={{ overflowWrap: "anywhere" }}>
          "{value}"
        </span>
      );
    } else if (value === null) {
      display = <span className="text-muted-foreground">null</span>;
    } else if (typeof value === "boolean") {
      display = <span className={classifyValue(value)}>{String(value)}</span>;
    } else if (typeof value === "number") {
      display = <span className={classifyValue(value)}>{value}</span>;
    } else {
      display = <span>{String(value)}</span>;
    }

    // Stacked layout for long keys: key on its own line, value indented below.
    // This prevents the long key from squeezing the value into a tiny column.
    if (isLongKey) {
      return (
        <div
          className="py-[1px] leading-relaxed min-w-0"
          style={{ paddingLeft: depth * INDENT }}
        >
          <div
            className="font-mono text-[12px] text-sky-700 dark:text-sky-300 break-all"
            style={{ overflowWrap: "anywhere" }}
          >
            {name}:
          </div>
          <div className="font-mono text-[12px] min-w-0 pl-3" style={{ overflowWrap: "anywhere" }}>
            {display}
          </div>
        </div>
      );
    }

    return (
      <div
        className="flex items-start gap-1 py-[1px] leading-relaxed min-w-0"
        style={{ paddingLeft: depth * INDENT }}
      >
        {name !== null && (
          <span className="font-mono text-[12px] text-sky-700 dark:text-sky-300 shrink-0 max-w-[60%] truncate">
            {name}:
          </span>
        )}
        <span className="font-mono text-[12px] min-w-0 break-words" style={{ overflowWrap: "anywhere" }}>
          {display}
        </span>
      </div>
    );
  }

  const isArr = Array.isArray(value);
  const entries = isArr
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);

  // Inline-preview for small arrays/objects of scalars: render the full literal
  // (e.g. ["branch:to:intent"] or ["__pregel_pull", "intent"]) instead of a
  // collapsed [N] count, so users don't have to click to see short values.
  const allScalar = entries.every(([, v]) => v === null || typeof v !== "object");
  const isShortScalarCollection = entries.length > 0 && entries.length <= 4 && allScalar;
  const inlinePreview = isShortScalarCollection ? JSON.stringify(value) : null;

  return (
    <div style={{ paddingLeft: depth > 0 ? INDENT : 0 }} className="min-w-0">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="flex items-center gap-1 py-[1px] text-left hover:bg-muted/40 rounded-sm px-0.5 -ml-0.5 w-full min-w-0"
      >
        <ChevronRight
          className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${
            expanded ? "rotate-90" : ""
          }`}
        />
        {name !== null && (
          <span
            className="font-mono text-[12px] font-semibold text-sky-700 dark:text-sky-300 min-w-0 break-all"
            style={{ overflowWrap: "anywhere" }}
          >
            {name}:
          </span>
        )}
        <span className="font-mono text-[12px] text-muted-foreground shrink-0">
          {isArr ? `[${entries.length}]` : `{${entries.length}}`}
        </span>
      </button>
      {expanded && (
        <div className="border-l border-border/40 ml-1.5 min-w-0">
          {entries.map(([k, v]) => (
            <TreeNode
              key={k}
              name={k}
              value={v}
              depth={depth + 1}
              initialExpandedDepth={initialExpandedDepth}
              path={`${path}.${k}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function StringifiedJsonLeaf({
  name,
  raw,
  pretty,
  depth,
}: {
  name: string | null;
  raw: string;
  pretty: string;
  depth: number;
  path: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();
  const lineCount = pretty.split("\n").length;
  const charCount = raw.length;
  const isLongKey = name !== null && name.length > LONG_KEY_THRESHOLD;

  // For long keys, stack the header on its own line so the JSON-in-string
  // badge doesn't get squeezed.
  if (isLongKey) {
    return (
      <div style={{ paddingLeft: depth > 0 ? INDENT : 0 }} className="min-w-0">
        <div className="py-[1px] min-w-0">
          <div
            className="font-mono text-[12px] font-semibold text-sky-700 dark:text-sky-300 break-all"
            style={{ overflowWrap: "anywhere" }}
          >
            {name}:
          </div>
          <div className="flex items-center gap-1 py-[1px] flex-wrap pl-3">
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="flex items-center gap-1 hover:bg-muted/40 rounded-sm px-0.5 -ml-0.5"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${
                  expanded ? "rotate-90" : ""
                }`}
              />
              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                JSON-in-string · {lineCount}L · {charCount}c
              </span>
            </button>
            <Button
              variant="ghost"
              size="sm"
              className="h-5 px-1.5"
              onClick={(e) => {
                e.stopPropagation();
                navigator.clipboard.writeText(pretty);
                setCopied(true);
                toast({ title: "Copied", description: "Pretty JSON copied to clipboard" });
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </Button>
          </div>
          {expanded && (
            <pre
              className="mt-1 mb-2 ml-5 p-2.5 rounded-md bg-muted/60 border border-border/50 overflow-auto max-h-96 max-w-full min-w-0 text-[11px] leading-relaxed font-mono whitespace-pre-wrap break-words"
              style={{ overflowWrap: "anywhere" }}
            >
              {pretty}
            </pre>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ paddingLeft: depth > 0 ? INDENT : 0 }} className="min-w-0">
      <div className="flex items-center gap-1 py-[1px] flex-wrap">
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="flex items-center gap-1 hover:bg-muted/40 rounded-sm px-0.5 -ml-0.5"
        >
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${
              expanded ? "rotate-90" : ""
            }`}
          />
          {name !== null && (
            <span className="font-mono text-[12px] font-semibold text-sky-700 dark:text-sky-300">
              {name}:
            </span>
          )}
          <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
            JSON-in-string · {lineCount}L · {charCount}c
          </span>
        </button>
        <Button
          variant="ghost"
          size="sm"
          className="h-5 px-1.5"
          onClick={(e) => {
            e.stopPropagation();
            navigator.clipboard.writeText(pretty);
            setCopied(true);
            toast({ title: "Copied", description: "Pretty JSON copied to clipboard" });
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? (
            <Check className="h-3 w-3 text-emerald-500" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
        </Button>
      </div>
      {expanded && (
        <pre
          className="mt-1 mb-2 ml-5 p-2.5 rounded-md bg-muted/60 border border-border/50 overflow-auto max-h-96 max-w-full min-w-0 text-[11px] leading-relaxed font-mono whitespace-pre-wrap break-words"
          style={{ overflowWrap: "anywhere" }}
        >
          {pretty}
        </pre>
      )}
    </div>
  );
}

export function JsonViewer({ data, name = "root", initialExpandedDepth = 1 }: JsonViewerProps) {
  return (
    <div className="text-foreground min-w-0">
      <TreeNode
        name={name}
        value={data}
        depth={0}
        initialExpandedDepth={initialExpandedDepth}
        path=""
      />
    </div>
  );
}
