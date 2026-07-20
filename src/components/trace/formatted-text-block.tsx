"use client";

import { useState, useMemo } from "react";
import { Copy, Check, ChevronRight, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { tryPrettyJson } from "@/lib/trace-parser";
import { useToast } from "@/hooks/use-toast";

interface FormattedTextBlockProps {
  text: string;
  label?: string;
  variant?: "default" | "error" | "warning";
  maxHeight?: string;
  detectJson?: boolean;
}

export function FormattedTextBlock({ text, label, variant = "default", maxHeight = "max-h-64", detectJson = true }: FormattedTextBlockProps) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { toast } = useToast();
  const { displayText, isJson, lineCount } = useMemo(() => {
    if (detectJson) { const pretty = tryPrettyJson(text); if (pretty) return { displayText: pretty, isJson: true, lineCount: pretty.split("\n").length }; }
    return { displayText: text, isJson: false, lineCount: text.split("\n").length };
  }, [text, detectJson]);
  const variantClasses = { default: "bg-muted/40 border-border/50 text-foreground", error: "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300", warning: "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-700 dark:text-amber-300" }[variant];
  const charCount = text.length;
  const isLong = lineCount > 8 || charCount > 500;
  return (
    <div className={`mt-2 rounded-md border ${variantClasses}`}>
      <div className="flex items-center gap-2 px-2.5 py-1.5 border-b border-inherit/40 flex-wrap">
        {variant === "error" && <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
        {label && <span className="text-[11px] font-semibold uppercase tracking-wide truncate">{label}</span>}
        {isJson && <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">JSON · {lineCount}L · {charCount}c</span>}
        {!isJson && isLong && <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted-foreground/15 text-muted-foreground">{lineCount}L · {charCount}c</span>}
        <div className="flex-1" />
        {isLong && <button type="button" onClick={() => setExpanded((e) => !e)} className="flex items-center gap-0.5 text-[10px] hover:underline" title={expanded ? "Collapse" : "Expand"}><ChevronRight className={`h-3 w-3 transition-transform ${expanded ? "rotate-90" : ""}`} />{expanded ? "less" : "more"}</button>}
        <Button variant="ghost" size="sm" className="h-5 px-1.5 shrink-0" onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(displayText); setCopied(true); toast({ title: "Copied", description: "Content copied to clipboard" }); setTimeout(() => setCopied(false), 1500); }}>
          {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
        </Button>
      </div>
      <div className={`overflow-auto min-w-0 ${expanded ? "max-h-[60vh]" : isLong ? "max-h-32" : maxHeight}`}>
        <pre className="p-2.5 m-0 text-[11px] leading-relaxed font-mono whitespace-pre-wrap break-words min-w-0" style={{ overflowWrap: "anywhere" }}>{displayText}</pre>
      </div>
    </div>
  );
}
