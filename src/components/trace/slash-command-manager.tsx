"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, Pencil, Check, X, RotateCcw, Terminal } from "lucide-react";

interface SlashCommand {
  id: string;
  command: string;
  description: string;
  instruction: string;
  icon?: string;
}

export function SlashCommandManager({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const { toast } = useToast();

  // Form state
  const [formCommand, setFormCommand] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formInstruction, setFormInstruction] = useState("");
  const [formIcon, setFormIcon] = useState("⚡");

  const fetchCommands = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/llm/slash-commands");
      const data = await res.json();
      setCommands(data.commands || []);
    } catch {
      toast({ title: "Failed to load commands", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (open) fetchCommands();
  }, [open, fetchCommands]);

  const resetForm = () => {
    setFormCommand(""); setFormDescription(""); setFormInstruction(""); setFormIcon("⚡");
    setEditingId(null); setCreating(false);
  };

  const startEdit = (cmd: SlashCommand) => {
    setEditingId(cmd.id); setCreating(false);
    setFormCommand(cmd.command); setFormDescription(cmd.description);
    setFormInstruction(cmd.instruction); setFormIcon(cmd.icon || "⚡");
  };

  const startCreate = () => {
    resetForm(); setCreating(true);
  };

  const handleSave = async () => {
    if (!formCommand.trim() || !formInstruction.trim()) {
      toast({ title: "Command and instruction are required", variant: "destructive" });
      return;
    }
    const body = {
      action: editingId ? "update" : "create",
      id: editingId || undefined,
      command: formCommand.trim(),
      description: formDescription.trim(),
      instruction: formInstruction.trim(),
      icon: formIcon.trim() || "⚡",
    };
    try {
      const res = await fetch("/api/llm/slash-commands", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error("Save failed");
      toast({ title: editingId ? "Command updated" : "Command created" });
      resetForm();
      await fetchCommands();
    } catch {
      toast({ title: "Save failed", variant: "destructive" });
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await fetch("/api/llm/slash-commands", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", id }),
      });
      toast({ title: "Command deleted" });
      if (editingId === id) resetForm();
      await fetchCommands();
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  };

  const handleReset = async () => {
    try {
      await fetch("/api/llm/slash-commands", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset" }),
      });
      toast({ title: "Reset to defaults" });
      resetForm();
      await fetchCommands();
    } catch {
      toast({ title: "Reset failed", variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) resetForm(); }}>
      <DialogContent className="sm:max-w-[640px] max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Terminal className="h-4 w-4" /> Slash Commands
          </DialogTitle>
          <DialogDescription>
            Configure custom slash commands. Each command maps to an instruction that&apos;s prepended to the user&apos;s message when sent to the LLM. Commands persist across server restarts.
          </DialogDescription>
        </DialogHeader>

        {/* Command list */}
        <div className="flex-1 overflow-y-auto space-y-1 min-h-0">
          {loading ? (
            <div className="text-center py-4 text-xs text-muted-foreground">Loading...</div>
          ) : (
            commands.map((cmd) => (
              <div key={cmd.id} className={`flex items-center gap-2 p-2 rounded-md border transition-colors ${editingId === cmd.id ? "border-primary bg-primary/5" : "border-border/60 hover:bg-muted/40"}`}>
                <span className="text-base shrink-0">{cmd.icon || "⚡"}</span>
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-xs font-semibold text-primary">{cmd.command}</div>
                  <div className="text-[10px] text-muted-foreground truncate">{cmd.description}</div>
                </div>
                <button onClick={() => editingId === cmd.id ? resetForm() : startEdit(cmd)} className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground shrink-0">
                  {editingId === cmd.id ? <X className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                </button>
                <button onClick={() => handleDelete(cmd.id)} className="p-1 rounded hover:bg-red-100 text-muted-foreground hover:text-red-600 shrink-0">
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Edit/Create form */}
        {(editingId || creating) && (
          <div className="border-t border-border pt-3 space-y-2">
            <div className="grid grid-cols-[60px_1fr] gap-2 items-center">
              <Label className="text-xs">Icon</Label>
              <div className="flex gap-2">
                <Input value={formIcon} onChange={(e) => setFormIcon(e.target.value)} className="h-7 w-12 text-center text-sm" maxLength={2} />
                <Input value={formCommand} onChange={(e) => setFormCommand(e.target.value)} placeholder="/my-command" className="h-7 text-xs font-mono flex-1" />
              </div>
            </div>
            <div className="grid grid-cols-[60px_1fr] gap-2 items-center">
              <Label className="text-xs">Desc</Label>
              <Input value={formDescription} onChange={(e) => setFormDescription(e.target.value)} placeholder="Short description shown in autocomplete" className="h-7 text-xs" />
            </div>
            <div className="grid grid-cols-[60px_1fr] gap-2 items-start">
              <Label className="text-xs mt-1">Prompt</Label>
              <Textarea value={formInstruction} onChange={(e) => setFormInstruction(e.target.value)} placeholder="The instruction prompt sent to the LLM when this command is used" className="text-xs min-h-[60px] max-h-[120px] resize-y" />
            </div>
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="ghost" onClick={resetForm}>Cancel</Button>
              <Button size="sm" onClick={handleSave}><Check className="h-3 w-3 mr-1" />{editingId ? "Update" : "Create"}</Button>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 border-t pt-3">
          {!editingId && !creating && (
            <>
              <Button variant="ghost" size="sm" onClick={handleReset}><RotateCcw className="h-3 w-3 mr-1" />Reset to defaults</Button>
              <Button size="sm" onClick={startCreate}><Plus className="h-3 w-3 mr-1" />New command</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
