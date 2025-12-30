/**
 * Type definitions for Granola data structures and configuration
 */

// ============================================================================
// Granola Cache Data Structures
// ============================================================================

export interface GranolaCache {
  cache: string; // Double-encoded JSON string
}

export interface GranolaCacheInner {
  state: GranolaState;
  version: string;
}

export interface GranolaState {
  documents: Record<string, GranolaDocument>;
  transcripts: Record<string, GranolaTranscript>;
  events: any[];
  people: Record<string, any>;
  calendars: Record<string, any>;
  panelTemplates: Record<string, any>;
  sharedDocuments: Record<string, any>;
  sharedWithMeUnreadDocuments: Record<string, any>;
  documentPanels: Record<string, any>;
  meetingsMetadata: Record<string, any>;
}

export interface GranolaDocument {
  id: string;
  title: string;
  type: string;
  created_at: string;
  updated_at: string;
  valid_meeting?: boolean;
  people?: {
    creator?: Person;
    attendees?: Person[];
  };
  notes?: any; // Rich text structure
  notes_markdown?: string;
  summary?: string;
  google_calendar_event?: CalendarEvent;
  [key: string]: any; // Allow additional fields
}

export interface GranolaTranscript {
  id: string;
  document_id: string;
  segments: TranscriptSegment[];
  created_at: string;
  updated_at: string;
  [key: string]: any;
}

export interface TranscriptSegment {
  speaker: string;
  text: string;
  timestamp: number;
  start_time?: string;
  end_time?: string;
}

export interface Person {
  name: string;
  email?: string;
  [key: string]: any;
}

export interface CalendarEvent {
  id: string;
  summary: string;
  start: { dateTime: string };
  end: { dateTime: string };
  [key: string]: any;
}

// ============================================================================
// Configuration
// ============================================================================

export interface Config {
  cache_file?: string;
  webhooks: WebhookConfig[];
  filters?: FilterConfig;
  payload?: PayloadConfig;
  retry?: RetryConfig;
  state_db?: string;
  logging?: LoggingConfig;
  debounce_seconds?: number;
  max_concurrent_webhooks?: number;
}

export interface WebhookConfig {
  name: string;
  url: string;
  enabled?: boolean;
  timeout?: number;
  headers?: Record<string, string>;
}

export interface FilterConfig {
  document_types?: string[];
  valid_meetings_only?: boolean;
  min_age_seconds?: number;
  require_fields?: string[];
  exclude_title_patterns?: string[];
}

export interface PayloadConfig {
  format?: 'full' | 'minimal' | 'custom';
  include_fields?: string[];
  template?: string;
}

export interface RetryConfig {
  max_attempts?: number;
  initial_delay?: number;
  max_delay?: number;
  backoff_multiplier?: number;
  retry_status_codes?: number[];
}

export interface LoggingConfig {
  level?: 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';
  file?: string;
  max_size_mb?: number;
  backup_count?: number;
}

// ============================================================================
// Webhook Payload
// ============================================================================

export interface WebhookPayload {
  event: 'granola.document.created' | 'granola.document.updated';
  timestamp: string;
  version: string;
  data: GranolaDocument | GranolaTranscript;
}

// ============================================================================
// State Database
// ============================================================================

export interface SeenDocument {
  id: string;
  created_at: string;
  updated_at: string;
  title: string | null;
  first_seen_at: string;
  last_webhook_sent_at: string | null;
  webhook_status: 'pending' | 'success' | 'failed' | null;
  retry_count: number;
}

export interface WebhookQueueItem {
  id: number;
  document_id: string;
  payload: string; // JSON string
  webhook_url: string;
  created_at: string;
  attempts: number;
  last_attempt_at: string | null;
  next_retry_at: string | null;
  error_message: string | null;
}

// ============================================================================
// Internal Types
// ============================================================================

export interface ParsedCacheData {
  documents: Record<string, GranolaDocument>;
  transcripts: Record<string, GranolaTranscript>;
  version: string;
  parsed_at: string;
}
