import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

// Mock fs module before importing parser
vi.mock("fs", async () => {
  const actual = await vi.importActual<typeof fs>("fs");
  return {
    ...actual,
    readFileSync: vi.fn(),
    existsSync: vi.fn(),
  };
});

// Import after mocking
import {
  parseGranolaCache,
  getDocumentById,
  getTranscriptByDocumentId,
  formatTranscript,
  cacheExists,
} from "./parser";

// Sample test data
const mockDocument = {
  id: "test-doc-1",
  title: "Test Meeting",
  type: "meeting",
  created_at: "2025-01-15T10:00:00Z",
  updated_at: "2025-01-15T11:00:00Z",
  valid_meeting: true,
  notes_plain: "These are test notes",
  notes_markdown: "# Test Notes\n\nSome markdown content",
  people: {
    creator: { name: "Test User", email: "test@example.com" },
    attendees: [
      { name: "Attendee 1", email: "attendee1@example.com" },
      { name: "Attendee 2", email: "attendee2@example.com" },
    ],
  },
  google_calendar_event: {
    id: "cal-123",
    summary: "Test Calendar Event",
    start: { dateTime: "2025-01-15T10:00:00Z" },
    end: { dateTime: "2025-01-15T11:00:00Z" },
  },
};

const mockTranscript = [
  {
    id: "seg-1",
    document_id: "test-doc-1",
    text: "Hello, how are you?",
    source: "microphone" as const,
    start_timestamp: "2025-01-15T10:00:00Z",
    end_timestamp: "2025-01-15T10:00:05Z",
    is_final: true,
  },
  {
    id: "seg-2",
    document_id: "test-doc-1",
    text: "I'm doing great, thanks!",
    source: "system" as const,
    start_timestamp: "2025-01-15T10:00:06Z",
    end_timestamp: "2025-01-15T10:00:10Z",
    is_final: true,
  },
];

const createMockCache = (
  documents: Record<string, typeof mockDocument>,
  transcripts: Record<string, typeof mockTranscript>
) => {
  const innerData = {
    state: {
      documents,
      transcripts,
      events: [],
      people: {},
      calendars: {},
    },
    version: "1.0",
  };

  return {
    cache: JSON.stringify(innerData),
  };
};

describe("Granola Parser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset module cache to clear the parser's internal cache
    vi.resetModules();
  });

  describe("cacheExists", () => {
    it("should return true when cache file exists", async () => {
      const { existsSync } = await import("fs");
      vi.mocked(existsSync).mockReturnValue(true);

      const { cacheExists } = await import("./parser");
      expect(cacheExists()).toBe(true);
    });

    it("should return false when cache file does not exist", async () => {
      const { existsSync } = await import("fs");
      vi.mocked(existsSync).mockReturnValue(false);

      const { cacheExists } = await import("./parser");
      expect(cacheExists()).toBe(false);
    });
  });

  describe("parseGranolaCache", () => {
    it("should parse documents from cache file", async () => {
      const { existsSync, readFileSync } = await import("fs");
      vi.mocked(existsSync).mockReturnValue(true);

      const mockCache = createMockCache(
        { "test-doc-1": mockDocument },
        { "test-doc-1": mockTranscript }
      );
      vi.mocked(readFileSync).mockReturnValue(JSON.stringify(mockCache));

      const { parseGranolaCache } = await import("./parser");
      const documents = parseGranolaCache();

      expect(documents).toHaveLength(1);
      expect(documents[0]).toMatchObject({
        id: "test-doc-1",
        title: "Test Meeting",
        type: "meeting",
        valid_meeting: true,
      });
    });

    it("should return empty array when cache file does not exist", async () => {
      const { existsSync } = await import("fs");
      vi.mocked(existsSync).mockReturnValue(false);

      const { parseGranolaCache } = await import("./parser");
      const documents = parseGranolaCache();

      expect(documents).toEqual([]);
    });

    it("should return empty array on parse error", async () => {
      const { existsSync, readFileSync } = await import("fs");
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFileSync).mockReturnValue("invalid json");

      const { parseGranolaCache } = await import("./parser");
      const documents = parseGranolaCache();

      expect(documents).toEqual([]);
    });

    it("should handle multiple documents", async () => {
      const { existsSync, readFileSync } = await import("fs");
      vi.mocked(existsSync).mockReturnValue(true);

      const doc2 = { ...mockDocument, id: "test-doc-2", title: "Second Meeting" };
      const mockCache = createMockCache(
        { "test-doc-1": mockDocument, "test-doc-2": doc2 },
        {}
      );
      vi.mocked(readFileSync).mockReturnValue(JSON.stringify(mockCache));

      const { parseGranolaCache } = await import("./parser");
      const documents = parseGranolaCache();

      expect(documents).toHaveLength(2);
    });
  });

  describe("getDocumentById", () => {
    it("should return document when it exists", async () => {
      const { existsSync, readFileSync } = await import("fs");
      vi.mocked(existsSync).mockReturnValue(true);

      const mockCache = createMockCache(
        { "test-doc-1": mockDocument },
        {}
      );
      vi.mocked(readFileSync).mockReturnValue(JSON.stringify(mockCache));

      const { getDocumentById } = await import("./parser");
      const doc = getDocumentById("test-doc-1");

      expect(doc).not.toBeNull();
      expect(doc?.title).toBe("Test Meeting");
    });

    it("should return null when document does not exist", async () => {
      const { existsSync, readFileSync } = await import("fs");
      vi.mocked(existsSync).mockReturnValue(true);

      const mockCache = createMockCache({}, {});
      vi.mocked(readFileSync).mockReturnValue(JSON.stringify(mockCache));

      const { getDocumentById } = await import("./parser");
      const doc = getDocumentById("non-existent");

      expect(doc).toBeNull();
    });
  });

  describe("getTranscriptByDocumentId", () => {
    it("should return transcript segments for document", async () => {
      const { existsSync, readFileSync } = await import("fs");
      vi.mocked(existsSync).mockReturnValue(true);

      const mockCache = createMockCache(
        { "test-doc-1": mockDocument },
        { "test-doc-1": mockTranscript }
      );
      vi.mocked(readFileSync).mockReturnValue(JSON.stringify(mockCache));

      const { getTranscriptByDocumentId } = await import("./parser");
      const transcript = getTranscriptByDocumentId("test-doc-1");

      expect(transcript).toHaveLength(2);
      expect(transcript[0].text).toBe("Hello, how are you?");
      expect(transcript[1].text).toBe("I'm doing great, thanks!");
    });

    it("should return empty array when no transcript exists", async () => {
      const { existsSync, readFileSync } = await import("fs");
      vi.mocked(existsSync).mockReturnValue(true);

      const mockCache = createMockCache(
        { "test-doc-1": mockDocument },
        {}
      );
      vi.mocked(readFileSync).mockReturnValue(JSON.stringify(mockCache));

      const { getTranscriptByDocumentId } = await import("./parser");
      const transcript = getTranscriptByDocumentId("test-doc-1");

      expect(transcript).toEqual([]);
    });
  });

  describe("formatTranscript", () => {
    it("should format transcript segments with speaker labels", async () => {
      const { formatTranscript } = await import("./parser");
      const formatted = formatTranscript(mockTranscript);

      expect(formatted).toContain("[You] Hello, how are you?");
      expect(formatted).toContain("[Other] I'm doing great, thanks!");
    });

    it("should return empty string for empty transcript", async () => {
      const { formatTranscript } = await import("./parser");
      const formatted = formatTranscript([]);

      expect(formatted).toBe("");
    });
  });
});

describe("Data integrity", () => {
  it("should preserve all document fields through parsing", async () => {
    const { existsSync, readFileSync } = await import("fs");
    vi.mocked(existsSync).mockReturnValue(true);

    const mockCache = createMockCache(
      { "test-doc-1": mockDocument },
      { "test-doc-1": mockTranscript }
    );
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify(mockCache));

    const { getDocumentById } = await import("./parser");
    const doc = getDocumentById("test-doc-1");

    expect(doc).not.toBeNull();
    expect(doc?.notes_plain).toBe("These are test notes");
    expect(doc?.notes_markdown).toBe("# Test Notes\n\nSome markdown content");
    expect(doc?.people?.attendees).toHaveLength(2);
    expect(doc?.google_calendar_event?.summary).toBe("Test Calendar Event");
  });

  it("should preserve transcript segment structure", async () => {
    const { existsSync, readFileSync } = await import("fs");
    vi.mocked(existsSync).mockReturnValue(true);

    const mockCache = createMockCache(
      { "test-doc-1": mockDocument },
      { "test-doc-1": mockTranscript }
    );
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify(mockCache));

    const { getTranscriptByDocumentId } = await import("./parser");
    const transcript = getTranscriptByDocumentId("test-doc-1");

    expect(transcript[0]).toMatchObject({
      id: "seg-1",
      document_id: "test-doc-1",
      source: "microphone",
      is_final: true,
    });
  });
});
