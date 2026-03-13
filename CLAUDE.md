# Agent Automation Platform

Small agent automation platform built with Next.js 16, React 19, Tailwind 4, and ShadCN (base-nova style).

## Stack

- **Framework**: Next.js 16 (App Router, RSC enabled)
- **UI**: ShadCN base-nova style, Tailwind 4, Lucide icons
- **Package manager**: bun (use `bun add` / `bunx` for packages)
- **AI**: Claude API via `CLAUDE_API_KEY` in `.env`

## Guidelines

- **ShadCN components**: use them as much as possible. Add new ones freely via `bunx shadcn@latest add <component>`.
- **Visual polish is secondary**: focus on functionality and results. Ship working features over pixel-perfect UI.
- **Testing**: use Playwright MCP to test outputs in a real browser. Verify features work end-to-end, not just that they render.
- **Prefer looking into library source code** to solve problems related to them, rather than guessing. Reiterated from global instructions.
- **NEVER assume defaults, API behaviors, or library internals** without checking actual source or docs first.

## Commands

- `bun dev` - start dev server
- `bun run build` - production build
- `bun run lint` - ESLint
