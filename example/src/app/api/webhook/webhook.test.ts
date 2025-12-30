import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the database
vi.mock("~/server/db", () => ({
  db: {
    webhook: {
      create: vi.fn(),
    },
  },
}));

// Mock the SSE broadcast
vi.mock("~/server/sse", () => ({
  broadcast: vi.fn(),
}));

// Helper to create a mock request
function createMockRequest(body: unknown): Request {
  return new Request("http://localhost:3000/api/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("Webhook API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should accept valid webhook payload and store in database", async () => {
    const { db } = await import("~/server/db");
    const { broadcast } = await import("~/server/sse");
    const { POST } = await import("./route");

    const mockWebhook = {
      id: 1,
      documentId: "doc-123",
      documentTitle: "Test Meeting",
      documentType: "meeting",
      validMeeting: true,
      receivedAt: new Date(),
      payload: "{}",
    };

    vi.mocked(db.webhook.create).mockResolvedValue(mockWebhook);

    const payload = {
      event: "granola.document.created",
      timestamp: "2025-01-15T10:00:00Z",
      version: "1.0",
      data: {
        id: "doc-123",
        title: "Test Meeting",
        type: "meeting",
        created_at: "2025-01-15T10:00:00Z",
        updated_at: "2025-01-15T10:00:00Z",
        valid_meeting: true,
      },
    };

    const request = createMockRequest(payload);
    const response = await POST(request);
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.success).toBe(true);
    expect(result.id).toBe(1);

    // Verify database was called
    expect(db.webhook.create).toHaveBeenCalledWith({
      data: {
        documentId: "doc-123",
        documentTitle: "Test Meeting",
        documentType: "meeting",
        validMeeting: true,
        payload: JSON.stringify(payload),
      },
    });

    // Verify SSE broadcast was called
    expect(broadcast).toHaveBeenCalledWith({
      type: "new_webhook",
      webhook: expect.objectContaining({
        id: 1,
        documentId: "doc-123",
        documentTitle: "Test Meeting",
      }),
    });
  });

  it("should reject payload missing event field", async () => {
    const { POST } = await import("./route");

    const payload = {
      data: { id: "doc-123" },
    };

    const request = createMockRequest(payload);
    const response = await POST(request);
    const result = await response.json();

    expect(response.status).toBe(400);
    expect(result.error).toBe("Invalid webhook payload");
  });

  it("should reject payload missing data field", async () => {
    const { POST } = await import("./route");

    const payload = {
      event: "granola.document.created",
    };

    const request = createMockRequest(payload);
    const response = await POST(request);
    const result = await response.json();

    expect(response.status).toBe(400);
    expect(result.error).toBe("Invalid webhook payload");
  });

  it("should handle database errors gracefully", async () => {
    const { db } = await import("~/server/db");
    const { POST } = await import("./route");

    vi.mocked(db.webhook.create).mockRejectedValue(new Error("DB Error"));

    const payload = {
      event: "granola.document.created",
      timestamp: "2025-01-15T10:00:00Z",
      version: "1.0",
      data: {
        id: "doc-123",
        title: "Test Meeting",
        type: "meeting",
        created_at: "2025-01-15T10:00:00Z",
        updated_at: "2025-01-15T10:00:00Z",
      },
    };

    const request = createMockRequest(payload);
    const response = await POST(request);
    const result = await response.json();

    expect(response.status).toBe(500);
    expect(result.error).toBe("Internal server error");
  });

  it("should handle documents without optional fields", async () => {
    const { db } = await import("~/server/db");
    const { POST } = await import("./route");

    const mockWebhook = {
      id: 2,
      documentId: "doc-456",
      documentTitle: null,
      documentType: null,
      validMeeting: null,
      receivedAt: new Date(),
      payload: "{}",
    };

    vi.mocked(db.webhook.create).mockResolvedValue(mockWebhook);

    const payload = {
      event: "granola.document.updated",
      timestamp: "2025-01-15T10:00:00Z",
      version: "1.0",
      data: {
        id: "doc-456",
        created_at: "2025-01-15T10:00:00Z",
        updated_at: "2025-01-15T10:00:00Z",
      },
    };

    const request = createMockRequest(payload);
    const response = await POST(request);
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.success).toBe(true);

    expect(db.webhook.create).toHaveBeenCalledWith({
      data: {
        documentId: "doc-456",
        documentTitle: null,
        documentType: null,
        validMeeting: null,
        payload: JSON.stringify(payload),
      },
    });
  });
});

describe("Webhook payload structure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should store complete payload as JSON string", async () => {
    const { db } = await import("~/server/db");
    const { POST } = await import("./route");

    vi.mocked(db.webhook.create).mockResolvedValue({
      id: 3,
      documentId: "doc-789",
      documentTitle: "Full Meeting",
      documentType: "meeting",
      validMeeting: true,
      receivedAt: new Date(),
      payload: "{}",
    });

    const payload = {
      event: "granola.document.created",
      timestamp: "2025-01-15T10:00:00Z",
      version: "1.0",
      data: {
        id: "doc-789",
        title: "Full Meeting",
        type: "meeting",
        created_at: "2025-01-15T10:00:00Z",
        updated_at: "2025-01-15T10:00:00Z",
        valid_meeting: true,
        notes_plain: "Some notes",
        people: {
          attendees: [{ name: "Person 1" }],
        },
      },
    };

    const request = createMockRequest(payload);
    await POST(request);

    // Get the last call to db.webhook.create
    const calls = vi.mocked(db.webhook.create).mock.calls;
    const lastCall = calls[calls.length - 1][0];
    const storedPayload = JSON.parse(lastCall.data.payload);

    expect(storedPayload.data.notes_plain).toBe("Some notes");
    expect(storedPayload.data.people.attendees).toHaveLength(1);
  });
});
