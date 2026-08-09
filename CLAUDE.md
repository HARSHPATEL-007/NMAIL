# N0VA MAIL — Development Guide

## Project Structure

```
NMAIL/
├── packages/
│   ├── shared/       # Types, constants, utilities (no runtime deps)
│   ├── core/         # SMTP/IMAP server, storage, processing pipeline
│   ├── api/          # REST + GraphQL API (Fastify + Mercurius)
│   ├── web/          # Next.js web client (React 18)
│   ├── ai-agents/    # N0VA1O agent framework
│   └── sdk/          # Client SDK for external integrations
├── infrastructure/   # Docker, Kubernetes, Terraform
├── docs/             # Architecture docs, runbooks
├── docker-compose.yml
├── package.json      # Root workspace
├── pnpm-workspace.yaml
└── turbo.json        # Build orchestration
```

## Quick Start

```bash
# Install dependencies
pnpm install

# Start infrastructure (MongoDB, Redis, MinIO, ClamAV)
pnpm docker:up

# Start all packages in dev mode
pnpm dev

# Or start individual packages
pnpm --filter @n0va/api dev
pnpm --filter @n0va/web dev
```

## Architecture Decisions

1. **Monorepo with pnpm workspaces** — shared types and utilities in `@n0va/shared`
2. **TypeScript strict mode** — no `any`, no implicit types
3. **Fastify over Express** — better performance, built-in schema validation
4. **Mercurius for GraphQL** — native Fastify integration
5. **MongoDB for metadata** — sharded by `{tenant_id, _id}`
6. **Redis for caching + queues** — BullMQ for background jobs
7. **MinIO for attachments** — S3-compatible object storage
8. **Next.js App Router** for the web client

## Coding Conventions

- No semicolons (consistent with existing codebase style)
- Use `type` over `interface` except for declaration merging
- All packages use ESM (`"type": "module"` implicitly via `.js` extensions in imports)
- Each package exports via `index.ts` barrel file

## Key Components

### Core (`@n0va/core`)
- SMTP server (receiving)
- Outbound SMTP relay (sending with DKIM)
- IMAP server (mailbox access)
- MongoDB storage adapter (metadata)
- S3/MinIO adapter (attachments)
- Message processing pipeline (virus scan, DLP, AI enrichment)
- Search engine (full-text + semantic)

### API (`@n0va/api`)
- REST endpoints under `/v1/mail/`
- GraphQL at `/graphql`
- WebSocket at `/ws`
- JWT authentication middleware
- Rate limiting (1000 req/min default)
- ABAC authorization

### AI Agents (`@n0va/ai-agents`)
- Agent personas: concierge, reply, meeting, task, compliance, threat
- Tool registry (40+ tools)
- HITL (human-in-the-loop) escalation
- Sandbox execution for bulk operations
- MCP-compatible tool schemas

## Testing

```bash
# All packages
pnpm test

# Single package
pnpm --filter @n0va/core test
```

## Building for Production

```bash
pnpm build
docker-compose up --build
```
