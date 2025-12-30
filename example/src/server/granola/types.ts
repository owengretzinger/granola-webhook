/**
 * Type definitions for Granola data structures
 */

export interface GranolaCache {
  cache: string; // Double-encoded JSON string
}

export interface GranolaCacheInner {
  state: GranolaState;
  version: string;
}

export interface GranolaState {
  documents: Record<string, GranolaDocument>;
  transcripts: Record<string, TranscriptSegment[]>; // Keyed by document_id, value is array of segments
  documentPanels: Record<string, Record<string, DocumentPanel>>; // Keyed by document_id, then panel_id
  events: unknown[];
  people: Record<string, unknown>;
  calendars: Record<string, unknown>;
}

/**
 * AI-generated panel (Summary, Action Items, etc.)
 */
export interface DocumentPanel {
  id: string;
  document_id: string;
  title: string;
  content: ProseMirrorDoc | null;
  template_slug?: string;
  created_at: string;
  updated_at?: string;
  deleted_at?: string | null;
}

/**
 * ProseMirror document structure used by Granola for notes
 */
export interface ProseMirrorDoc {
  type: "doc";
  content: ProseMirrorNode[];
}

export interface ProseMirrorNode {
  type: string;
  content?: ProseMirrorNode[];
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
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
  notes?: unknown;
  notes_plain?: string;
  notes_markdown?: string;
  summary?: string | object;
  google_calendar_event?: CalendarEvent;
  [key: string]: unknown;
}

export interface TranscriptSegment {
  id: string;
  document_id: string;
  text: string;
  source: "microphone" | "system";
  start_timestamp: string;
  end_timestamp: string;
  is_final: boolean;
}

export interface Person {
  name?: string;
  email?: string;
  details?: {
    person?: {
      name?: {
        fullName?: string;
      };
      avatar?: string;
      employment?: {
        name?: string;
        title?: string;
      };
    };
    company?: {
      name?: string;
    };
  };
  [key: string]: unknown;
}

/**
 * Get display name from a Person object
 */
export function getPersonDisplayName(person: Person | null | undefined): string {
  if (!person) return "Unknown";
  // Try direct name first
  if (person.name) return person.name;
  // Then try details.person.name.fullName
  if (person.details?.person?.name?.fullName) {
    return person.details.person.name.fullName;
  }
  // Fall back to email
  if (person.email) return person.email.split("@")[0] ?? person.email;
  return "Unknown";
}

export interface CalendarEvent {
  id: string;
  summary: string;
  start: { dateTime: string };
  end: { dateTime: string };
  [key: string]: unknown;
}

export interface WebhookPayload {
  event: "granola.document.created" | "granola.document.updated";
  timestamp: string;
  version: string;
  data: GranolaDocument;
}
