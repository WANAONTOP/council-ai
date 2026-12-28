# Council AI

**Multiple Minds. One Best Answer.**

Council AI is a full-stack multi-agent AI collaboration and debate platform built with Next.js (App Router), TypeScript, Tailwind CSS, Framer Motion, React Flow, and server-side multi-provider AI integrations.

## Features

- **7-Phase Debate Orchestration Engine**: Understanding → Independent Analysis (parallel) → Open Discussion (with early stopping) → Cross-Examination → Improvement → Weighted Rubric Evaluation → Final Consensus.
- **9 AI Provider Integrations**: OpenAI, Anthropic Claude, Google Gemini, DeepSeek, xAI Grok, Mistral AI, OpenRouter, Ollama (local), and Custom OpenAI-compatible endpoints.
- **7 Debate Modes**: Quick, Balanced (default), Deep Think, Research, Coding, Business, and Custom.
- **Live Streaming Room**: Real-time Server-Sent Events (SSE) with actual backend Pause, Resume, Stop, Force Final Answer, Extend Round, Add Instruction, and Ask Specific Agent controls.
- **Interactive Agent Network**: React Flow live graph showing animated stance-colored communication edges (Agree, Disagree, Info, Improve, Verify) and a click-to-inspect agent drawer.
- **Final Report & Exports**: Copy Markdown, Download DOCX, Download Markdown, Export JSON, Print/PDF, revocable Share Links, and **Review Again** with version history.
- **File Upload & RAG**: Chunking, retrieval, and prompt-injection fencing for TXT, MD, CSV, PDF, DOCX, images, and source code files.
- **Security**: AES-256-GCM encrypted server-side API key storage, Zod validation, SSRF URL blocking, sliding-window rate limiting, safe Markdown rendering, and secret redaction.
- **Supabase Ready**: Complete SQL migration with 18 tables, indexes, and Row Level Security policies at `supabase/migrations/0001_initial_schema.sql`.
- **Clearly Labeled Demo Mode**: When no live API keys are configured, debates transparently run in Demo Mode so you can explore the full experience before connecting keys.

## Quick Start

```bash
cd council-ai
npm install
cp .env.example .env.local
# Generate an encryption key:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# Paste into COUNCIL_ENCRYPTION_KEY in .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and visit **API Connections** in the left sidebar to add and test your provider API keys.

## Supabase Database Setup

1. Create a Supabase project.
2. Run [supabase/migrations/0001_initial_schema.sql](supabase/migrations/0001_initial_schema.sql) in the SQL Editor.
3. Add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to `.env.local`.

## Docker Deployment

```bash
docker compose up --build
```

## Verification & Tests

```bash
npm run build
node --test tests/smoke.test.mjs
```

## Important Note on Live Provider Verification

Automated tests verify core crypto, validation, security, and orchestration utilities offline. Live external AI API calls require your own API keys configured in `.env.local` or via the **API Connections** screen.
