import { NextRequest, NextResponse } from "next/server";
import { comprehendTrace } from "@/lib/llm/comprehension";
import { enrichSpans } from "@/lib/trace-parser";
import { getLLMConfig } from "@/lib/llm/config";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { traceSpans } = body;
    if (!traceSpans || !Array.isArray(traceSpans)) return NextResponse.json({ error: "traceSpans array required" }, { status: 400 });
    const config = getLLMConfig();
    if (!config.apiKey) return NextResponse.json({ error: "LLM not configured. Set your API key in the Settings panel first." }, { status: 400 });
    const enriched = enrichSpans(traceSpans);
    if (enriched.length === 0) return NextResponse.json({ error: "No valid spans found" }, { status: 400 });
    const signal = req.signal;
    const comprehension = await comprehendTrace(enriched, { signal, onProgress: (msg) => console.log("[comprehend]", msg) });
    return NextResponse.json({ comprehension });
  } catch (e) {
    console.error("Comprehend API error:", e);
    return NextResponse.json({ error: (e as Error).message || "Internal server error" }, { status: 500 });
  }
}
