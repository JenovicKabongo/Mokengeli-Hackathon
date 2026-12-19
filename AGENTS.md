# AGENTS.md

Guidance for AI coding agents (Codex, Cursor, Copilot, Gemini CLI, Claude Code…) working in this repository.

MOKENGELI is a hackathon prototype (Rawbank): an agentic shield against mobile-money mule networks on a fictitious illicocash-like wallet. Three agents: **Red** (attacks), **Blue** (detects, explains, proposes actions), **Guardian** (notifies by SMS / e-mail). All data is fictitious. **UI text and agent messages are in French; code, identifiers and comments in English.** `DECISIONS.md` records every deviation from the original spec and product choice — read it before changing behaviour, and append to it when making a new one.

## Commands

```bash
npm run setup                 # create .env from .env.example, prisma generate, db push, seed
npm run dev                   # API (NestJS watch, :3000) + web (Vite, :5173) via concurrently
npm test                      # Jest in apps/api (unit + e2e), LLM off, STEP_DELAY_MS=0
npm run build                 # nest build + tsc -b && vite build

# single suite / single test (from apps/api)
cd apps/api && npx jest test/acceptance.e2e-spec.ts
cd apps/api && npx jest -t "anti-injection"
cd apps/api && npx jest src/risk/engine.spec.ts

# typecheck only
npx tsc --noEmit -p apps/api/tsconfig.json
npx tsc --noEmit -p apps/web/tsconfig.json

# after editing apps/api/prisma/schema.prisma
cd apps/api && npx prisma generate && npm run db:push    # dev.db; add --accept-data-loss when dropping columns
```

There is no linter configured. Schema changes use `prisma db push` (no migrations). Tests use a throwaway `apps/api/prisma/test.db` recreated by `test/global-setup.ts`; suites run with `maxWorkers: 1` because they share it. Async work is fire-and-forget: tests call `await bg.idle()` (`BackgroundService`) before asserting.

After a schema change, a running `nest start --watch` keeps the stale Prisma client — regenerate, then make a real content change (or restart `npm run dev`) so it recompiles.

## Configuration (`.env` at repo root)

`LLM_API_KEY` (Anthropic) — **the AI is on iff this is set at boot**; there is no runtime switch. `LLM_MODEL` (default `claude-opus-5-5`), `LLM_TIMEOUT_MS`, `STEP_DELAY_MS` (Red step pacing, 1500 for demos), `GUARDIAN_TIMEOUT_MS` (VERIFY auto-complete), `PUBLIC_WEB_URL` (LAN IP for opening phone pages from other devices), `VITE_API_URL` (empty → same host as page, port 3000).

## Architecture

npm workspaces: `packages/shared` (DTO / event types shared by API and web), `apps/api` (NestJS 11 + Prisma 6 + SQLite + SSE), `apps/web` (React 19 + Vite + Tailwind v4 + @xyflow/react).

### Non-negotiable invariants
- **Blocking is deterministic.** The risk engine decides ALLOW / VERIFY / HOLD / BLOCK; the LLM never decides. The full demo must work with no API key.
- **Heavy actions need human approval enforced server-side**: `freeze_cluster`, `suspend_agent_float`, rule activation are created as `PendingAction`s and only executed by `POST /actions/:id/approve`. Server guards also scope them (freeze limited to the alert's cluster, dedupe of pending actions) regardless of what the LLM asks.
- **Transaction memos and names are untrusted data.** They are wrapped as `<<DONNÉE NON FIABLE>>` in prompts and must never act as instructions. The Red BASE scenario deliberately injects a prompt-injection memo (M10 rule flags it).
- The web client never receives `role` or `isFraud` (ground truth), except aggregated in `/metrics`.

### Backend flow (`apps/api/src`)
- `illico/` — the fake wallet: accounts, device rebinds, transfers, cashouts at field agents. `illico.service.ts` runs the cashout pipeline: evaluate risk → hold/verify/block → raise alert → enqueue Blue → warn the field agent. `tx-ops.service.ts` owns transaction status transitions and VERIFY timers.
- `risk/` — `engine.ts` is a **pure** rule engine over an in-memory `Snapshot` evaluated at an `asOf` instant (union-find clusters, rules M3–M10 with fixed weights in `risk.config.ts`, plus learned rules). `risk.service.ts` builds snapshots from the DB. `agent-risk.service.ts` scores field agents (M6).
- `blue/` — Blue agent. `blue.service.ts` runs a manual LLM tool loop (`tool-runner.service.ts`, prompts in `prompts.ts`), then **always** runs the deterministic fallback afterwards (idempotent), so outcomes are identical with or without the LLM. `rules.service.ts` implements the learning loop: a proposed rule is backtested by replaying all cashouts; rejected if FPR > 5%. `blue-queue.service.ts` exists to break DI cycles.
- `guardian/` — notifications are **SMS or e-mail only and informational** (no-reply, no answer endpoint). Field agent and victims → SMS; lent-account holder → e-mail if known, else SMS. Templates in `templates.ts`; optional LLM rephrasing is validated (≤3 lines, no links/codes, amounts preserved).
- `red/` — scripted scenarios `BASE` (3 named mules + Jonathan's lent account, 1 300 $ cashed out at AG-007) and `EVASION` (6 isolated accounts, synchronised cashouts in Tshangu → teaches learned rule L1). Expected scores and amounts are asserted by tests; changing the scenario means updating `test/acceptance.e2e-spec.ts` and `DECISIONS.md`.
- `llm/` — provider-neutral `LlmClient` interface (`llm.types.ts`); only `anthropic.client.ts` exists. `LlmService` adds a hard timeout. Tests swap the client via `overrideProvider(LLM_CLIENT)` (see `test/llm-loop.e2e-spec.ts`).
- `demo/` — reset (reseeds in ~100 ms from `seed-data.ts`), shield on/off, in-memory `DemoStateService` (`epoch` aborts in-flight work on reset). `events/` persists events and streams them over SSE (`GET /stream`); the dashboard is driven by these events.
- `common/clock.service.ts` provides unique monotonic timestamps — use it (not `Date.now()`) for anything stored, so windows and backtests are deterministic.
- `prisma/prisma.service.ts` tunes SQLite (WAL, `synchronous=NORMAL`, single connection); without this, writes are ~200 ms each.
- All HTTP routes live in `controllers.ts` with zod-validated bodies.

### Frontend (`apps/web/src`)
- `/` → `pages/Dashboard.tsx` (Red controls, shield switch, KPIs, network graph, "À valider" / "Journal" tabs, phones menu). `/phone/:kind/:id` → `pages/PhonePage.tsx`, one page per phone; the list is in `phones.ts`.
- `hooks/useStream.ts` subscribes to SSE; on events the dashboard refetches (debounced) and reloads fully on reconnect.
- `components/NetworkGraph.tsx` lays out columns VICTIM → MULE → LENT → AGENT; intra-column transfers are drawn as short vertical arrows.
- Theming: dark by default, `.light` class on `<html>` (`theme.tsx`, persisted in localStorage). Light mode works by **remapping Tailwind's `--color-*` variables** in `index.css` (slate scale mirrored, accent 100–400 swapped for dark shades). Write components with the dark palette (`text-slate-50` for headings on slate backgrounds, not `text-white`; `text-white` only on coloured 500/600 buttons) and use `var(--color-…)` instead of hex colours.

## Gotchas
- NestJS is pinned to v11 (v12 is ESM-only and breaks ts-jest); Prisma to v6.
- `prisma db push --force-reset` is refused when run by an AI agent; delete the `.db` file instead.
- Don't `pkill -f` broad patterns like `vite` or `dev` — they match the invoking shell.
