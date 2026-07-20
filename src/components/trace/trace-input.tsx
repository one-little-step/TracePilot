"use client";

import { useState, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Upload, FileText, Sparkles, FileJson, Trash2, FolderOpen } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { TraceSpan } from "@/lib/trace-types";
import { parseTraceInput } from "@/lib/trace-parser";
import { LLMSettingsButton } from "./llm-settings";

interface TraceInputProps {
  onLoad: (spans: TraceSpan[], filename: string) => void;
  spanCount: number;
  filename: string | null;
}

export function TraceInput({ onLoad, spanCount, filename }: TraceInputProps) {
  const [text, setText] = useState("");
  const [activeTab, setActiveTab] = useState("paste");
  const fileRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const [dragOver, setDragOver] = useState(false);

  const handleFile = useCallback(
    async (file: File) => {
      try {
        if (!file.name.match(/\.(json|txt)$/i)) {
          toast({
            title: "Unsupported file",
            description: "Please upload a .json file",
            variant: "destructive",
          });
          return;
        }
        const content = await file.text();
        const spans = parseTraceInput(content);
        onLoad(spans, file.name);
        toast({
          title: "Loaded",
          description: `${spans.length} spans from ${file.name}`,
        });
      } catch (e) {
        toast({
          title: "Parse failed",
          description: (e as Error).message,
          variant: "destructive",
        });
      }
    },
    [onLoad, toast]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const handleLoadSample = useCallback(async () => {
    try {
      const res = await fetch("/sample-trace.json");
      const content = await res.text();
      const spans = parseTraceInput(content);
      onLoad(spans, "sample-trace.json");
      toast({
        title: "Sample loaded",
        description: `${spans.length} spans from sample GAIA trace`,
      });
    } catch (e) {
      toast({
        title: "Failed to load sample",
        description: (e as Error).message,
        variant: "destructive",
      });
    }
  }, [onLoad, toast]);

  const handleParseText = useCallback(() => {
    try {
      const spans = parseTraceInput(text);
      onLoad(spans, "pasted.json");
      toast({
        title: "Loaded",
        description: `${spans.length} spans parsed from text`,
      });
    } catch (e) {
      toast({
        title: "Parse failed",
        description: (e as Error).message,
        variant: "destructive",
      });
    }
  }, [text, onLoad, toast]);

  return (
    <div className="border-b border-border bg-card/50">
      <div className="flex items-center gap-2 px-3 py-2 flex-wrap">
        <div className="flex items-center gap-2">
          <FileJson className="h-4 w-4 text-emerald-500" />
          <span className="font-semibold text-sm">Trace Inspector</span>
        </div>
        {filename && (
          <span className="text-xs text-muted-foreground font-mono px-1.5 py-0.5 rounded bg-muted">
            {filename} · {spanCount} spans
          </span>
        )}
        <div className="flex-1" />
        <LLMSettingsButton />
        <Button onClick={handleLoadSample} variant="outline" size="sm" className="h-7">
          <Sparkles className="h-3 w-3 mr-1" />
          Load sample
        </Button>
        <Button
          onClick={() => fileRef.current?.click()}
          variant="outline"
          size="sm"
          className="h-7"
        >
          <FolderOpen className="h-3 w-3 mr-1" />
          Upload file
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,.txt,application/json,text/plain"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = "";
          }}
        />
      </div>

      <div className="px-3 pb-2">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="h-7">
            <TabsTrigger value="paste" className="text-xs">
              <FileText className="h-3 w-3 mr-1" />
              Paste JSON
            </TabsTrigger>
            <TabsTrigger value="drop" className="text-xs">
              <Upload className="h-3 w-3 mr-1" />
              Drag & drop
            </TabsTrigger>
          </TabsList>
          <TabsContent value="paste" className="mt-2">
            <div className="flex gap-2">
              <Textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder='Paste a JSON array of OpenTelemetry spans here. e.g. [{"name": "...", "context": {"span_id": "0x..."}, ...}]'
                className="font-mono text-[11px] min-h-[60px] max-h-[120px] resize-y"
              />
              <div className="flex flex-col gap-1">
                <Button
                  onClick={handleParseText}
                  size="sm"
                  className="h-7"
                  disabled={!text.trim()}
                >
                  Parse
                </Button>
                <Button
                  onClick={() => setText("")}
                  size="sm"
                  variant="ghost"
                  className="h-7"
                  disabled={!text}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            </div>
          </TabsContent>
          <TabsContent value="drop" className="mt-2">
            <div
              onDrop={handleDrop}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              className={`border-2 border-dashed rounded-md p-4 text-center text-xs cursor-pointer transition-colors ${
                dragOver
                  ? "border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/20"
                  : "border-border text-muted-foreground"
              }`}
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="h-5 w-5 mx-auto mb-1 opacity-50" />
              Drop a .json file here, or click to browse
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
