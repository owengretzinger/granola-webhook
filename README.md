# Granola Webhook Daemon

Automatically send webhooks when Granola creates meeting notes. This daemon monitors Granola's local cache file and sends HTTP webhooks to configured endpoints whenever new notes or transcripts are created.

## Features

- ✅ **Real-time Monitoring**: Detects new Granola notes immediately using file system events
- ✅ **Reliable Delivery**: Webhook queue with automatic retries and exponential backoff
- ✅ **Flexible Filtering**: Configure which documents to send based on type, age, and other criteria
- ✅ **TypeScript**: Fully typed for safety and maintainability
- ✅ **Built with Bun**: Fast and efficient

## Installation

### Prerequisites

- [Bun](https://bun.sh) installed
- Granola app installed and running on macOS
- A webhook endpoint to send data to

### Install Dependencies

```bash
bun install
```

### Build

```bash
bun run build
```

## Quick Start

### 1. Initialize Configuration

```bash
node dist/index.js init
```

This creates a default configuration file at `~/.config/granola-webhook/config.json`.

### 2. Configure Webhook URL

Edit the configuration file and set your webhook URL:

```bash
export GRANOLA_WEBHOOK_URL="https://your-webhook-endpoint.com/webhooks"
export GRANOLA_WEBHOOK_TOKEN="your-secret-token"  # Optional
```

Or edit the config file directly:

```json
{
  "webhooks": [
    {
      "name": "primary",
      "url": "https://your-webhook-endpoint.com/webhooks",
      "headers": {
        "Content-Type": "application/json",
        "Authorization": "Bearer your-token"
      },
      "enabled": true
    }
  ]
}
```

### 3. Test Your Webhook

```bash
node dist/index.js test-webhook
```

### 4. Start the Daemon

```bash
node dist/index.js start
```

The daemon will now monitor Granola and send webhooks for new meeting notes!

## CLI Commands

| Command | Description |
|---------|-------------|
| `init` | Create default configuration file |
| `start` | Start the daemon (foreground) |
| `status` | Show statistics (documents seen, webhooks sent, etc.) |
| `logs [-f]` | View daemon logs (use `-f` to follow) |
| `test-webhook` | Send a test webhook to verify configuration |
| `config` | Show current configuration |
| `--help` | Show help |

## Configuration

The configuration file is located at `~/.config/granola-webhook/config.json`.

### Full Configuration Example

```json
{
  "cache_file": "~/Library/Application Support/Granola/cache-v3.json",
  "webhooks": [
    {
      "name": "primary",
      "url": "${GRANOLA_WEBHOOK_URL}",
      "headers": {
        "Content-Type": "application/json",
        "Authorization": "Bearer ${GRANOLA_WEBHOOK_TOKEN}"
      },
      "enabled": true,
      "timeout": 30000
    }
  ],
  "filters": {
    "valid_meetings_only": false,
    "min_age_seconds": 30,
    "document_types": ["meeting"],
    "require_fields": ["title", "created_at"],
    "exclude_title_patterns": ["^Test.*", ".*\\[DRAFT\\].*"]
  },
  "payload": {
    "format": "full"
  },
  "retry": {
    "max_attempts": 5,
    "initial_delay": 60,
    "max_delay": 3600,
    "backoff_multiplier": 2,
    "retry_status_codes": [429, 500, 502, 503, 504]
  },
  "state_db": "~/.local/share/granola-webhook/state.db",
  "logging": {
    "level": "INFO",
    "file": "~/.local/share/granola-webhook/daemon.log",
    "max_size_mb": 10,
    "backup_count": 3
  },
  "debounce_seconds": 5,
  "max_concurrent_webhooks": 3
}
```

### Configuration Options

#### Webhooks

- `name`: Friendly name for the webhook
- `url`: Webhook endpoint URL (supports environment variable substitution with `${VAR_NAME}`)
- `enabled`: Set to `false` to disable this webhook
- `timeout`: Request timeout in milliseconds (default: 30000)
- `headers`: HTTP headers to send with the webhook

#### Filters

- `valid_meetings_only`: Only send documents where `valid_meeting: true`
- `min_age_seconds`: Wait this many seconds after document creation before sending
- `document_types`: Array of document types to include (e.g., `["meeting"]`)
- `require_fields`: Only send documents that have these fields
- `exclude_title_patterns`: Regex patterns to exclude documents by title

#### Retry

- `max_attempts`: Maximum number of retry attempts (default: 5)
- `initial_delay`: Initial retry delay in seconds (default: 60)
- `max_delay`: Maximum retry delay in seconds (default: 3600)
- `backoff_multiplier`: Exponential backoff multiplier (default: 2)
- `retry_status_codes`: HTTP status codes that trigger a retry

## Webhook Payload Format

The daemon sends webhooks in this format:

```json
{
  "event": "granola.document.created",
  "timestamp": "2025-12-30T16:00:00.000Z",
  "version": "1.0",
  "data": {
    "id": "doc-uuid",
    "title": "Meeting Title",
    "type": "meeting",
    "created_at": "2025-12-30T15:00:00.000Z",
    "updated_at": "2025-12-30T15:30:00.000Z",
    "valid_meeting": true,
    "people": {
      "creator": {
        "name": "John Doe",
        "email": "user@example.com"
      },
      "attendees": [...]
    },
    "notes": {...},
    "summary": "Meeting summary...",
    "google_calendar_event": {...}
  }
}
```

## How It Works

1. **File Monitoring**: The daemon uses `chokidar` to watch Granola's `cache-v3.json` file
2. **Change Detection**: When the file changes, it parses the double-encoded JSON
3. **New Documents**: Compares document IDs with SQLite database to find new documents
4. **Filtering**: Applies configured filters (valid_meetings_only, min_age, etc.)
5. **Queue**: Adds webhooks to SQLite queue
6. **Delivery**: Background worker sends webhooks with exponential backoff retry

## Development

### Run Tests

```bash
bun test
```

### Test File Watcher

Test that file monitoring works with your Granola installation:

```bash
bun run test:watcher
```

Then create/edit a note in Granola and verify events are detected.

### Development Mode

```bash
bun run dev
```

## Troubleshooting

### Daemon doesn't detect changes

- Verify Granola is installed and running
- Check the cache file exists: `ls -l ~/Library/Application\ Support/Granola/cache-v3.json`
- Run the test watcher: `bun run test:watcher`

### Webhooks not being sent

- Check configuration: `node dist/index.js config`
- Test webhook manually: `node dist/index.js test-webhook`
- View logs: `node dist/index.js logs -f`
- Check webhook queue: `node dist/index.js status`

### Environment variables not working

Make sure to export environment variables before starting:

```bash
export GRANOLA_WEBHOOK_URL="https://..."
export GRANOLA_WEBHOOK_TOKEN="..."
node dist/index.js start
```

## Architecture

```
┌─────────────────┐
│ Granola App     │
│ (updates cache) │
└────────┬────────┘
         │
         ▼
┌─────────────────────────────────────┐
│ cache-v3.json                       │
│ (double-encoded JSON)               │
└────────┬────────────────────────────┘
         │ File system events
         ▼
┌─────────────────────────────────────┐
│ File Watcher (chokidar)             │
│ - Detects changes                   │
│ - Debounces rapid updates (5s)      │
└────────┬────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────┐
│ Parser                              │
│ - Parse double-encoded JSON         │
│ - Extract documents/transcripts     │
└────────┬────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────┐
│ State Manager (SQLite)              │
│ - Track seen documents              │
│ - Webhook queue with retries        │
└────────┬────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────┐
│ Webhook Delivery                    │
│ - HTTP POST with retries            │
│ - Exponential backoff               │
│ - Concurrent delivery (max 3)       │
└─────────────────────────────────────┘
```

## License

MIT

## Contributing

Contributions welcome! Please open an issue or PR.
