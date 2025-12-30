# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a monorepo containing:
1. **Granola Webhook Daemon** (`/src`) - CLI daemon that monitors Granola's local cache and sends webhooks when meeting notes are created
2. **Example Web App** (`/example`) - Next.js 15 app that receives webhooks and displays meetings in real-time via SSE

## Common Commands

### Daemon (root)
```bash
bun run build          # Build to dist/
bun run dev            # Run daemon in dev mode
bun test               # Run tests
bun run test:watcher   # Test file watcher integration
```

### Example App (`/example`)
```bash
bun run dev            # Next.js dev server with Turbo
bun run build          # Production build
bun test               # Vitest tests
bun run test:run       # Single test run (no watch)
bun run typecheck      # TypeScript check
bun run db:generate    # Prisma generate
bun run db:push        # Push schema to DB
bun run db:studio      # Open Prisma Studio
```

### CLI Commands (after build)
```bash
node dist/index.js init          # Create default config
node dist/index.js start         # Start daemon
node dist/index.js status        # Show stats
node dist/index.js test-webhook  # Test webhook delivery
node dist/index.js config        # Display config
```

## Architecture

### Daemon Data Flow
```
Granola App → cache-v3.json → File Watcher (chokidar, 5s debounce)
    → Parser (double-encoded JSON) → StateManager (SQLite)
    → Filter → WebhookQueue → WebhookDelivery (axios + exponential backoff)
```

### Real-Time Updates (Example App)
```
Webhook POST /api/webhook → Prisma DB → SSE broadcast
    → Browser EventSource → React state update
```

## Key Components

### Daemon (`/src`)
- **daemon.ts** - Main orchestration: file watching, document filtering, webhook worker (processes queue every 10s)
- **state.ts** - SQLite with WAL mode: `seen_documents` and `webhook_queue` tables
- **config.ts** - Zod-validated config with env var substitution (`${VAR_NAME}`)
- **webhook.ts** - HTTP delivery with exponential backoff, retries on 429/5xx
- **parser.ts** - Parses Granola's double-encoded JSON cache format

### Example App (`/example/src`)
- **server/granola/parser.ts** - Granola cache parser with document panel support
- **server/granola/api.ts** - Granola API client for fetching transcripts not in local cache
- **server/sse.ts** - SSE client management and broadcast
- **app/api/webhook/route.ts** - Webhook receiver, stores to DB, broadcasts via SSE
- **app/page.tsx** - Dashboard with real-time meeting list, stats, and detail modal

### tRPC Routes (`/example/src/server/api/routers`)
- **meetings.ts** - `list`, `get` (with transcript fallback to API), `stats`, `recentWebhooks`

## Configuration

Config file: `~/.config/granola-webhook/config.json`

Key settings:
- `cache_file` - Granola cache path (default: `~/Library/Application Support/Granola/cache-v3.json`)
- `webhooks[].url` - Supports `${ENV_VAR}` substitution
- `filters.valid_meetings_only`, `min_age_seconds`, `exclude_title_patterns`
- `retry.max_attempts`, `initial_delay`, `backoff_multiplier`

## Webhook Payload Format
```json
{
  "event": "granola.document.created",
  "timestamp": "ISO-8601",
  "version": "1.0",
  "data": { /* GranolaDocument */ }
}
```

## Database Schemas

### Daemon SQLite (`~/.local/share/granola-webhook/state.db`)
- `seen_documents(id, first_seen_at, webhook_sent, webhook_sent_at)`
- `webhook_queue(id, document_id, webhook_name, payload, status, attempts, ...)`

### Example App Prisma (`/example/prisma/schema.prisma`)
- `Webhook(id, payload, documentId, documentTitle, documentType, validMeeting, receivedAt)`

## Granola Data Structure

Granola stores data in `cache-v3.json` as double-encoded JSON:
```
{ "state": "{\"documents\": {...}, \"transcripts\": {...}, \"documentPanels\": {...}}" }
```

Key nested structures:
- `state.documents[id]` - Meeting metadata, notes, people, calendar event
- `state.transcripts[documentId]` - Array of transcript segments with speaker/text
- `state.documentPanels[documentId]` - AI-generated summaries, action items (ProseMirror format)
