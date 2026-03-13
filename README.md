# Agent Automation Platform

A small agent automation platform that lets you describe a task in natural language and have an AI agent handle it. Built with Next.js 16, React 19, Tailwind 4, and ShadCN.

## Features

- Natural language prompt interface
- Streaming SSE timeline showing agent progress in real-time
- Structured JSON output via configurable schema
- File generation with download support
- Automatic CSV evaluation (structural + semantic)
- Optional GitHub MCP integration

## Stack

- **Framework**: Next.js 16 (App Router, RSC)
- **UI**: ShadCN (base-nova), Tailwind 4, Lucide icons
- **AI**: Claude API via Anthropic Agent SDK
- **Runtime**: Bun

## Getting Started

```bash
bun install
cp .env.example .env  # add your ANTHROPIC_API_KEY
bun dev
```

## Commands

- `bun dev` - start dev server
- `bun run build` - production build
- `bun run lint` - ESLint
