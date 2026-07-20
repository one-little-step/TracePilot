// LLM configuration — supports BYOK (bring your own key) with .env defaults.
export interface LLMConfig {
  endpoint: string;
  apiKey: string;
  model: string;
  organization?: string;
  temperature?: number;
  maxTokens?: number;
}

export const DEFAULT_CONFIG: LLMConfig = {
  endpoint: process.env.LLM_ENDPOINT || process.env.OPENAI_API_BASE || "https://api.openai.com/v1",
  apiKey: process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || "",
  model: process.env.LLM_MODEL || process.env.OPENAI_MODEL || "gpt-4o-mini",
  organization: process.env.LLM_ORGANIZATION || process.env.OPENAI_ORGANIZATION,
  temperature: process.env.LLM_TEMPERATURE ? Number(process.env.LLM_TEMPERATURE) : 0.3,
  maxTokens: process.env.LLM_MAX_TOKENS ? Number(process.env.LLM_MAX_TOKENS) : 4096,
};

let runtimeOverride: Partial<LLMConfig> = {};

export function getLLMConfig(): LLMConfig {
  return { ...DEFAULT_CONFIG, ...runtimeOverride };
}

export function setLLMConfigOverride(override: Partial<LLMConfig>): void {
  runtimeOverride = { ...override };
}

export function clearLLMConfigOverride(): void {
  runtimeOverride = {};
}
