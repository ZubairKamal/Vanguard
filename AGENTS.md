# AGENTS.md — VanguardERP

New ERP (print shop + accounting), built from scratch. The legacy ASP.NET
system in `/reference` is a reference for database structure, business logic,
and workflows only.

## Golden rules

- NEVER copy, convert, or import code from `/reference`. NEVER modify files in
  `/reference`.
- Match the old system's modules, data relationships, calculations, and
  workflows exactly — except its bugs and security flaws. If the plan does not
  already request a change to business behaviour, ASK before making one.
- No application code is written unless a task asks for it.

## Architecture

- Monorepo: pnpm workspaces + Turborepo.
- `apps/web` — Next.js App Router (the View).
- `apps/api` — NestJS (Controllers + Services; the Model is services +
  repositories + PostgreSQL functions, i.e. MVC).
- `packages/db` — Kysely schema/types + migrations.
- `packages/shared` — shared types, validation, constants.
- TypeScript strict everywhere.

## Database

- PostgreSQL. Schema access via Kysely. Versioned SQL migrations only.
- Business procedures are PL/pgSQL functions.
- Money is `numeric`/`decimal` — NEVER `float`/`double`.
- Every business table has `company_id`; EVERY query is scoped by it.

## Security & correctness

- Every endpoint checks permission server-side and FAILS CLOSED (deny by
  default).
- Multi-step writes run in a single transaction.
- Posted/immutable entries are never deleted — only reversed.
- Never expose raw database errors to users; map them to safe messages.
- Never commit secrets or keys.

## Workflow per task

Every task must end with:

1. Tests covering the change.
2. Lint clean.
3. Type check clean.
4. A PR description summarizing what changed and why.

## Definition of done

This file exists and is under 100 lines. Nothing else is required until a real
task is assigned.
