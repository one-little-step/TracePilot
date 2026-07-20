# TracePilot 🧑‍✈️

> Visualize OpenTelemetry / OpenLLMetry traces as interactive graphs, with an AI copilot for causal analysis.

TracePilot is a Next.js app that turns raw trace JSON into an explorable, time-scrubbable graph. It is designed for GenAI and agentic workflows (LangGraph, OpenLLMetry, custom OpenTelemetry instrumentation) and includes a built-in AI copilot to help interpret spans, backtrack errors, and inspect schema structure.

---

## Features

- **Interactive trace graph** — tree and waterfall views with color-coded span categories, error-path highlighting, and search.
- **Span inspector** — click any span to view full metadata, attributes, events, links, and a recursive JSON viewer.
- **Timeline scrubbing** — slider with play/pause animation to replay the trace over time.
- **AI copilot** — bring-your-own-key LLM agent with slash commands, conversation forking, and skills for error backtracking and schema comprehension.
- **AI highlight artifacts** — ask the copilot to highlight related spans; toggle highlights on/off in the graph.
- **Schema comprehension** — automatically summarize large traces into a structural overview.
- **Local-first** — no backend service required; SQLite database and file-based storage.

---

## Tech Stack

- **Framework:** [Next.js 16](https://nextjs.org/) + [React 19](https://react.dev/)
- **Styling:** [Tailwind CSS 4](https://tailwindcss.com/) + [shadcn/ui](https://ui.shadcn.com/)
- **Language:** TypeScript
- **Database:** SQLite via [Prisma](https://www.prisma.io/)
- **Runtime:** [Bun](https://bun.sh/)
- **Charts & layout:** [Recharts](https://recharts.org/) + [react-resizable-panels](https://github.com/bvaughn/react-resizable-panels)

---

## Quick Start

### Prerequisites

- [Bun](https://bun.sh/) installed
- (Optional) An LLM API key if you want to use the AI copilot

### Install dependencies

```bash
bun install
```

### Configure environment

Copy `.env` values as needed:

```bash
# Required for SQLite
DATABASE_URL=file:/path/to/your/db/custom.db

# Optional: AI copilot BYOK config
LLM_API_KEY=sk-...
LLM_ENDPOINT=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
```

### Initialize the database

```bash
bun run db:push
```

### Start the development server

```bash
bun run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Usage

1. Paste OpenTelemetry / OpenLLMetry trace JSON into the input panel, or load `public/sample-trace.json`.
2. Explore the graph: zoom, pan, search, and click spans.
3. Use the timeline slider to scrub through time.
4. Open the **AI Copilot** panel to chat about the trace, run slash commands, or ask the agent to highlight spans.

---

## Scripts

| Command | Description |
| --- | --- |
| `bun run dev` | Start the dev server on port 3000 |
| `bun run build` | Build the standalone Next.js app |
| `bun run start` | Run the production server |
| `bun run lint` | Run ESLint |
| `bun run db:push` | Push Prisma schema to SQLite |
| `bun run db:generate` | Generate Prisma client |
| `bun run db:migrate` | Run Prisma migrations |
| `bun run db:reset` | Reset the database |

---

## Project Structure

```
.
├── src/
│   ├── app/                 # Next.js app routes
│   ├── components/
│   │   ├── ui/              # shadcn/ui components
│   │   └── trace/           # Trace-specific UI components
│   ├── lib/
│   │   ├── trace-parser.ts  # Trace parsing and enrichment
│   │   ├── trace-types.ts   # TypeScript types
│   │   └── llm/             # LLM client, config, skills, tools
│   └── hooks/               # Custom React hooks
├── prisma/
│   └── schema.prisma        # Prisma schema (SQLite)
├── db/
│   └── custom.db            # SQLite database
├── public/
│   ├── sample-trace.json    # Example trace
│   └── skills/              # AI copilot skill docs
├── package.json
├── next.config.ts
├── tailwind.config.ts
└── .env
```

---

## LLM Configuration

The AI copilot uses a bring-your-own-key model. Set any compatible OpenAI-style endpoint in `.env`:

```bash
LLM_API_KEY=sk-...
LLM_ENDPOINT=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
LLM_TEMPERATURE=0.3
LLM_MAX_TOKENS=4096
```

You can also override settings at runtime via the **LLM Settings** dialog in the app.

---

## Deployment

The project is configured for standalone output:

```bash
bun run build
bun run start
```

The build produces a self-contained `.next/standalone` bundle.

---

## License

MIT
