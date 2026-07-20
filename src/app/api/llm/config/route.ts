import { NextRequest, NextResponse } from "next/server";
import { getLLMConfig, setLLMConfigOverride, DEFAULT_CONFIG } from "@/lib/llm/config";

export const runtime = "nodejs";

export async function GET() {
  const config = getLLMConfig();
  return NextResponse.json({
    endpoint: config.endpoint,
    apiKey: config.apiKey ? config.apiKey.slice(0, 8) + "..." + config.apiKey.slice(-4) : "",
    apiKeySet: !!config.apiKey,
    model: config.model,
    organization: config.organization,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    defaults: { endpoint: DEFAULT_CONFIG.endpoint, model: DEFAULT_CONFIG.model, apiKeySet: !!DEFAULT_CONFIG.apiKey },
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const override: Partial<typeof DEFAULT_CONFIG> = {};
    if (typeof body.endpoint === "string" && body.endpoint.trim()) override.endpoint = body.endpoint.trim();
    if (typeof body.apiKey === "string" && body.apiKey.trim()) override.apiKey = body.apiKey.trim();
    if (typeof body.model === "string" && body.model.trim()) override.model = body.model.trim();
    if (typeof body.organization === "string" && body.organization.trim()) override.organization = body.organization.trim();
    if (typeof body.temperature === "number") override.temperature = body.temperature;
    if (typeof body.maxTokens === "number") override.maxTokens = body.maxTokens;
    setLLMConfigOverride(override);
    const updated = getLLMConfig();
    return NextResponse.json({ success: true, config: { endpoint: updated.endpoint, apiKey: updated.apiKey ? updated.apiKey.slice(0, 8) + "..." + updated.apiKey.slice(-4) : "", apiKeySet: !!updated.apiKey, model: updated.model, organization: updated.organization, temperature: updated.temperature, maxTokens: updated.maxTokens } });
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

export async function DELETE() {
  setLLMConfigOverride({});
  return NextResponse.json({ success: true, message: "Reverted to defaults" });
}
