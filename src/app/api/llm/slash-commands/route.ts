import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";

export const runtime = "nodejs";

export interface SlashCommand {
  id: string;
  command: string;
  description: string;
  instruction: string;
  icon?: string;
}

const DEFAULT_COMMANDS: SlashCommand[] = [
  { id: "default-error-trace", command: "/error-trace", description: "Trace the root cause of all errors in this trace", instruction: "Find all error spans in this trace. For each error, walk the parent chain to identify the root cause. Use the error-backtracking skill. Highlight the causal chain nodes using the highlight_nodes tool.", icon: "🔍" },
  { id: "default-explain", command: "/explain", description: "Explain what this trace represents (overview)", instruction: "Provide a comprehensive overview of this trace: what it represents, its structure, key spans, overall purpose, and any notable patterns. Use the schema-inspection skill.", icon: "📖" },
  { id: "default-tokens", command: "/tokens", description: "Analyze token usage across all LLM calls", instruction: "Analyze the token usage across all LLM calls in this trace. Show total input/output tokens, identify which calls consumed the most, and suggest optimizations.", icon: "🪙" },
  { id: "default-slowest", command: "/slowest", description: "Find the slowest spans and bottlenecks", instruction: "Find the slowest spans in this trace. Identify bottlenecks by comparing each span's duration to its siblings. Highlight the top 5 slowest spans using the highlight_nodes tool.", icon: "⏱️" },
  { id: "default-current", command: "/current", description: "Analyze the currently selected node (@current)", instruction: "Analyze the currently selected node (@current). Explain what it does, its inputs/outputs, status, and how it fits in the overall trace flow. If it has an error, trace the root cause.", icon: "📍" },
];

// File-based persistence — survives server restarts
const DATA_FILE = path.join(process.cwd(), "db", "slash-commands.json");

async function loadCommands(): Promise<SlashCommand[]> {
  try {
    const content = await fs.readFile(DATA_FILE, "utf-8");
    return JSON.parse(content);
  } catch {
    // File doesn't exist — create with defaults
    await saveCommands(DEFAULT_COMMANDS);
    return [...DEFAULT_COMMANDS];
  }
}

async function saveCommands(cmds: SlashCommand[]): Promise<void> {
  try {
    await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
    await fs.writeFile(DATA_FILE, JSON.stringify(cmds, null, 2), "utf-8");
  } catch (e) {
    console.error("Failed to save slash commands:", e);
  }
}

export async function GET() {
  const commands = await loadCommands();
  return NextResponse.json({ commands });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action } = body;
    let commands = await loadCommands();

    if (action === "create") {
      const cmd: SlashCommand = {
        id: Math.random().toString(36).slice(2) + Date.now().toString(36),
        command: body.command,
        description: body.description || "",
        instruction: body.instruction || "",
        icon: body.icon || "⚡",
      };
      if (!cmd.command.startsWith("/")) cmd.command = "/" + cmd.command;
      commands.push(cmd);
      await saveCommands(commands);
      return NextResponse.json({ success: true, command: cmd });
    }

    if (action === "update") {
      const idx = commands.findIndex((c) => c.id === body.id);
      if (idx < 0) return NextResponse.json({ error: "Command not found" }, { status: 404 });
      commands[idx] = { ...commands[idx], command: body.command || commands[idx].command, description: body.description ?? commands[idx].description, instruction: body.instruction ?? commands[idx].instruction, icon: body.icon ?? commands[idx].icon };
      await saveCommands(commands);
      return NextResponse.json({ success: true, command: commands[idx] });
    }

    if (action === "delete") {
      commands = commands.filter((c) => c.id !== body.id);
      await saveCommands(commands);
      return NextResponse.json({ success: true });
    }

    if (action === "reset") {
      await saveCommands([...DEFAULT_COMMANDS]);
      return NextResponse.json({ success: true, commands: DEFAULT_COMMANDS });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
