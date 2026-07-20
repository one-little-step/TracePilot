"use client";

import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Settings, Eye, EyeOff, Check, Loader2, RotateCcw } from "lucide-react";

interface LLMConfigState {
  endpoint: string; apiKey: string; apiKeySet: boolean; model: string;
  organization: string; temperature: number; maxTokens: number;
  defaults: { endpoint: string; model: string; apiKeySet: boolean };
}

export function LLMSettingsButton() {
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<LLMConfigState | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const { toast } = useToast();
  const [endpoint, setEndpoint] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [temperature, setTemperature] = useState(0.3);
  const [maxTokens, setMaxTokens] = useState(4096);

  const fetchConfig = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/llm/config");
      if (!res.ok) throw new Error("Failed to fetch config");
      const data: LLMConfigState = await res.json();
      setConfig(data); setEndpoint(data.endpoint); setApiKey(""); setModel(data.model);
      setTemperature(data.temperature ?? 0.3); setMaxTokens(data.maxTokens ?? 4096);
    } catch (e) { toast({ title: "Failed to load config", description: (e as Error).message, variant: "destructive" }); }
    finally { setLoading(false); }
  };

  useEffect(() => { if (open) fetchConfig(); }, [open]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const body: Record<string, unknown> = { endpoint, model, temperature, maxTokens };
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      const res = await fetch("/api/llm/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error || "Failed to save"); }
      const data = await res.json(); setConfig(data.config); setApiKey("");
      toast({ title: "Settings saved", description: `Model: ${data.config.model}` }); setOpen(false);
    } catch (e) { toast({ title: "Save failed", description: (e as Error).message, variant: "destructive" }); }
    finally { setSaving(false); }
  };

  const handleReset = async () => {
    setSaving(true);
    try { await fetch("/api/llm/config", { method: "DELETE" }); toast({ title: "Reverted to defaults" }); await fetchConfig(); }
    catch (e) { toast({ title: "Reset failed", description: (e as Error).message, variant: "destructive" }); }
    finally { setSaving(false); }
  };

  const isConfigured = config?.apiKeySet;
  return (
    <>
      <Button variant="outline" size="sm" className="h-7" onClick={() => setOpen(true)}>
        <Settings className="h-3.5 w-3.5 mr-1" />LLM
        {isConfigured ? <Badge variant="secondary" className="ml-1.5 h-4 px-1 text-[9px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"><Check className="h-2.5 w-2.5 mr-0.5" />on</Badge>
        : <Badge variant="secondary" className="ml-1.5 h-4 px-1 text-[9px] bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400">setup</Badge>}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader><DialogTitle>LLM Configuration (BYOK)</DialogTitle><DialogDescription>Configure your LLM endpoint. Works with OpenAI, Anthropic (via LiteLLM proxy), or any OpenAI-compatible endpoint.</DialogDescription></DialogHeader>
          {loading ? <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div> : (
            <div className="space-y-4 py-2">
              <div className="space-y-1.5"><Label htmlFor="endpoint" className="text-xs font-medium">Endpoint URL</Label><Input id="endpoint" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://api.openai.com/v1" className="text-xs font-mono h-8" /><p className="text-[10px] text-muted-foreground">Any OpenAI-compatible /v1 endpoint.</p></div>
              <div className="space-y-1.5"><Label htmlFor="apiKey" className="text-xs font-medium">API Key {config?.apiKeySet && <span className="text-emerald-600">• configured</span>}</Label><div className="relative flex-1"><Input id="apiKey" type={showKey ? "text" : "password"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={config?.apiKeySet ? "(leave empty to keep current)" : "sk-..."} className="text-xs font-mono h-8 pr-8" /><button type="button" onClick={() => setShowKey((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">{showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}</button></div><p className="text-[10px] text-muted-foreground">Bearer token. Stored in memory (not persisted to disk).</p></div>
              <div className="space-y-1.5"><Label htmlFor="model" className="text-xs font-medium">Model name</Label><Input id="model" value={model} onChange={(e) => setModel(e.target.value)} placeholder="gpt-4o-mini" className="text-xs font-mono h-8" /><p className="text-[10px] text-muted-foreground">e.g. gpt-4o, claude-sonnet-4-6, deepseek/deepseek-chat</p></div>
              <div className="grid grid-cols-2 gap-3"><div className="space-y-1.5"><Label htmlFor="temp" className="text-xs font-medium">Temperature</Label><Input id="temp" type="number" step="0.1" min="0" max="2" value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} className="text-xs h-8" /></div><div className="space-y-1.5"><Label htmlFor="maxTokens" className="text-xs font-medium">Max tokens</Label><Input id="maxTokens" type="number" min="256" max="32768" value={maxTokens} onChange={(e) => setMaxTokens(Number(e.target.value))} className="text-xs h-8" /></div></div>
              {config?.defaults && <div className="text-[10px] text-muted-foreground border-t pt-2 mt-2"><span className="font-medium">Defaults from .env:</span> endpoint={config.defaults.endpoint} · model={config.defaults.model} · key {config.defaults.apiKeySet ? "set" : "not set"}</div>}
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="ghost" size="sm" onClick={handleReset} disabled={saving}><RotateCcw className="h-3 w-3 mr-1" />Reset to defaults</Button>
            <Button size="sm" onClick={handleSave} disabled={saving || loading}>{saving ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Check className="h-3 w-3 mr-1" />}Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
