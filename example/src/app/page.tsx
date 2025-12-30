"use client";

import { useEffect, useState, useCallback } from "react";
import { api } from "~/trpc/react";

// Types
type Meeting = {
  id: string;
  title: string;
  type: string;
  created_at: string;
  updated_at: string;
  valid_meeting?: boolean;
  summary?: string | object;
  notes_plain?: string;
  notes_markdown?: string;
  notes_text?: string | null;
  people?: {
    creator?: { name: string; email?: string };
    attendees?: Array<{ name: string; email?: string }>;
  };
  // Normalized data from API
  attendees?: Array<{ name: string; email?: string }>;
  creator?: { name: string; email?: string };
  // AI-generated panels (summaries, action items, etc.)
  panels?: Array<{
    id: string;
    title: string;
    content_text: string;
    template_slug?: string;
  }>;
  google_calendar_event?: {
    summary: string;
    start: { dateTime: string };
    end: { dateTime: string };
  };
  transcript?: Array<{
    id: string;
    text: string;
    source: "microphone" | "system";
    start_timestamp: string;
  }>;
};

// Format relative time
function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

// Format date nicely
function formatDateTime(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

// Format full date
function formatFullDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export default function Dashboard() {
  const [isLive, setIsLive] = useState(false);
  const [lastWebhook, setLastWebhook] = useState<string | null>(null);
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  const [testStatus, setTestStatus] = useState<"idle" | "sending" | "success" | "error">("idle");

  const utils = api.useUtils();

  // Fetch full meeting details with transcript when selected
  const { data: selectedMeeting, isLoading: meetingLoading } = api.meetings.get.useQuery(
    { id: selectedMeetingId! },
    { enabled: !!selectedMeetingId }
  );

  // Fetch meetings and stats
  const { data: meetingsData, isLoading: meetingsLoading } =
    api.meetings.list.useQuery({ limit: 50 });
  const { data: stats, isLoading: statsLoading } =
    api.meetings.stats.useQuery();

  // Invalidate queries when data changes
  const handleDataUpdate = useCallback(() => {
    void utils.meetings.list.invalidate();
    void utils.meetings.stats.invalidate();
  }, [utils]);

  // SSE connection for real-time updates
  useEffect(() => {
    const eventSource = new EventSource("/api/events");

    eventSource.onopen = () => {
      console.log("SSE connection opened");
    };

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as { type: string };
        if (data.type === "connected" || data.type === "heartbeat") {
          setIsLive(true);
        } else if (data.type === "new_webhook") {
          // Webhook received from daemon
          setLastWebhook(new Date().toISOString());
          handleDataUpdate();
        } else if (data.type === "cache_updated") {
          // Granola cache file changed - refresh data
          console.log("Cache updated, refreshing data...");
          handleDataUpdate();
        }
      } catch (e) {
        console.error("SSE parse error:", e);
      }
    };

    eventSource.onerror = () => {
      setIsLive(false);
    };

    return () => {
      eventSource.close();
    };
  }, [handleDataUpdate]);

  // Test webhook
  const sendTestWebhook = async () => {
    setTestStatus("sending");
    try {
      const res = await fetch("/api/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "granola.document.created",
          timestamp: new Date().toISOString(),
          version: "1.0",
          data: {
            id: `test-${Date.now()}`,
            title: "Test Webhook Meeting",
            type: "meeting",
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            valid_meeting: true,
          },
        }),
      });
      if (res.ok) {
        setTestStatus("success");
        setTimeout(() => setTestStatus("idle"), 3000);
      } else {
        setTestStatus("error");
      }
    } catch {
      setTestStatus("error");
    }
  };

  const meetings = (meetingsData?.meetings ?? []) as Meeting[];
  const webhookUrl = typeof window !== "undefined"
    ? `${window.location.origin}/api/webhook`
    : "http://localhost:3000/api/webhook";

  return (
    <div
      className="min-h-screen"
      style={{ backgroundColor: "var(--color-surface-0)" }}
    >
      {/* Header */}
      <header
        className="sticky top-0 z-50 border-b backdrop-blur-xl"
        style={{
          backgroundColor: "rgba(10, 11, 13, 0.8)",
          borderColor: "var(--color-border)",
        }}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <div
                className="h-8 w-8 rounded-lg flex items-center justify-center"
                style={{ backgroundColor: "var(--color-accent)" }}
              >
                <svg
                  className="h-5 w-5"
                  style={{ color: "var(--color-surface-0)" }}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M13 10V3L4 14h7v7l9-11h-7z"
                  />
                </svg>
              </div>
              <h1
                className="text-xl font-semibold tracking-tight"
                style={{ color: "var(--color-text-primary)" }}
              >
                Granola Webhooks
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Setup button */}
            <button
              onClick={() => setShowSetup(!showSetup)}
              className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors"
              style={{
                backgroundColor: showSetup ? "var(--color-surface-3)" : "var(--color-surface-2)",
                color: "var(--color-text-secondary)",
              }}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              Setup
            </button>

            {/* Live indicator */}
            <div
              className="flex items-center gap-2 rounded-full px-3 py-1.5 font-mono text-xs"
              style={{
                backgroundColor: isLive
                  ? "rgba(34, 211, 238, 0.1)"
                  : "rgba(248, 113, 113, 0.1)",
                color: isLive
                  ? "var(--color-accent)"
                  : "var(--color-danger)",
              }}
            >
              <span
                className={`h-2 w-2 rounded-full ${isLive ? "animate-pulse-glow" : ""}`}
                style={{
                  backgroundColor: isLive
                    ? "var(--color-accent)"
                    : "var(--color-danger)",
                }}
              />
              {isLive ? "LIVE" : "CONNECTING..."}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {/* Setup Panel */}
        {showSetup && (
          <div
            className="mb-8 animate-fade-in-up rounded-xl border p-6"
            style={{
              backgroundColor: "var(--color-surface-1)",
              borderColor: "var(--color-border)",
            }}
          >
            <h2
              className="mb-4 text-lg font-semibold"
              style={{ color: "var(--color-text-primary)" }}
            >
              Webhook Configuration
            </h2>

            <div className="space-y-4">
              <div>
                <label
                  className="mb-2 block text-sm font-medium"
                  style={{ color: "var(--color-text-secondary)" }}
                >
                  Webhook URL
                </label>
                <div className="flex gap-2">
                  <code
                    className="flex-1 rounded-lg border px-4 py-2.5 font-mono text-sm"
                    style={{
                      backgroundColor: "var(--color-surface-0)",
                      borderColor: "var(--color-border)",
                      color: "var(--color-accent)",
                    }}
                  >
                    {webhookUrl}
                  </code>
                  <button
                    onClick={() => navigator.clipboard.writeText(webhookUrl)}
                    className="rounded-lg border px-4 py-2 text-sm font-medium transition-colors hover:bg-[var(--color-surface-2)]"
                    style={{
                      borderColor: "var(--color-border)",
                      color: "var(--color-text-secondary)",
                    }}
                  >
                    Copy
                  </button>
                </div>
              </div>

              <div>
                <label
                  className="mb-2 block text-sm font-medium"
                  style={{ color: "var(--color-text-secondary)" }}
                >
                  Daemon Configuration
                </label>
                <pre
                  className="rounded-lg border p-4 font-mono text-sm overflow-x-auto"
                  style={{
                    backgroundColor: "var(--color-surface-0)",
                    borderColor: "var(--color-border)",
                    color: "var(--color-text-dim)",
                  }}
                >
{`# config.yaml (in granola-test root)
granola_cache_path: ~/Library/Application Support/Granola/cache-v3.json
webhooks:
  - url: ${webhookUrl}
    events:
      - meeting.created
      - meeting.updated

# Then run: bun run src/cli.ts start`}
                </pre>
              </div>

              <div className="flex items-center gap-4 pt-2">
                <button
                  onClick={sendTestWebhook}
                  disabled={testStatus === "sending"}
                  className="rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--color-accent)",
                    color: "var(--color-surface-0)",
                  }}
                >
                  {testStatus === "sending" ? "Sending..." : "Send Test Webhook"}
                </button>
                {testStatus === "success" && (
                  <span className="text-sm" style={{ color: "var(--color-success)" }}>
                    Test webhook sent successfully!
                  </span>
                )}
                {testStatus === "error" && (
                  <span className="text-sm" style={{ color: "var(--color-danger)" }}>
                    Failed to send test webhook
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Stats Grid */}
        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Total Meetings"
            value={stats?.totalMeetings ?? 0}
            icon={
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
              </svg>
            }
            loading={statsLoading}
          />
          <StatCard
            label="Valid Meetings"
            value={stats?.validMeetings ?? 0}
            icon={
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            }
            accent
            loading={statsLoading}
          />
          <StatCard
            label="Webhooks Total"
            value={stats?.webhooksReceived ?? 0}
            icon={
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
              </svg>
            }
            loading={statsLoading}
          />
          <StatCard
            label="Webhooks Today"
            value={stats?.webhooksToday ?? 0}
            icon={
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            }
            loading={statsLoading}
          />
        </div>

        {/* Last webhook notification */}
        {lastWebhook && (
          <div
            className="mb-6 animate-slide-in rounded-lg border px-4 py-3 font-mono text-sm"
            style={{
              backgroundColor: "rgba(34, 211, 238, 0.05)",
              borderColor: "var(--color-border-accent)",
              color: "var(--color-accent)",
            }}
          >
            <span style={{ color: "var(--color-text-dim)" }}>
              [NEW WEBHOOK]
            </span>{" "}
            Received at {formatDateTime(lastWebhook)}
          </div>
        )}

        {/* Meetings List */}
        <div
          className="rounded-xl border"
          style={{
            backgroundColor: "var(--color-surface-1)",
            borderColor: "var(--color-border)",
          }}
        >
          <div
            className="flex items-center justify-between border-b px-6 py-4"
            style={{ borderColor: "var(--color-border)" }}
          >
            <h2
              className="text-lg font-semibold"
              style={{ color: "var(--color-text-primary)" }}
            >
              All Meetings
            </h2>
            <span
              className="font-mono text-sm"
              style={{ color: "var(--color-text-dim)" }}
            >
              {meetingsData?.total ?? 0} total
            </span>
          </div>

          {meetingsLoading ? (
            <div className="flex items-center justify-center py-16">
              <div
                className="h-8 w-8 animate-spin rounded-full border-2 border-t-transparent"
                style={{ borderColor: "var(--color-accent)", borderTopColor: "transparent" }}
              />
            </div>
          ) : meetings.length === 0 ? (
            <div
              className="py-16 text-center"
              style={{ color: "var(--color-text-dim)" }}
            >
              <svg
                className="mx-auto mb-4 h-12 w-12"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"
                />
              </svg>
              <p className="text-sm">No meetings found</p>
              <p className="mt-1 text-xs" style={{ color: "var(--color-text-dim)" }}>
                Make sure Granola is installed and has meeting notes
              </p>
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {meetings.map((meeting, index) => (
                <MeetingRow
                  key={meeting.id}
                  meeting={meeting}
                  onClick={() => setSelectedMeetingId(meeting.id)}
                  style={{ animationDelay: `${index * 50}ms` }}
                />
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Meeting Detail Modal */}
      {selectedMeetingId && (
        <MeetingModal
          meeting={selectedMeeting as Meeting | null}
          loading={meetingLoading}
          onClose={() => setSelectedMeetingId(null)}
        />
      )}
    </div>
  );
}

// Stat Card Component
function StatCard({
  label,
  value,
  icon,
  accent = false,
  loading = false,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  accent?: boolean;
  loading?: boolean;
}) {
  return (
    <div
      className="animate-fade-in-up rounded-xl border p-5"
      style={{
        backgroundColor: "var(--color-surface-1)",
        borderColor: accent ? "var(--color-border-accent)" : "var(--color-border)",
      }}
    >
      <div className="flex items-start justify-between">
        <div>
          <p
            className="text-sm font-medium"
            style={{ color: "var(--color-text-secondary)" }}
          >
            {label}
          </p>
          {loading ? (
            <div
              className="mt-2 h-8 w-16 animate-pulse rounded"
              style={{ backgroundColor: "var(--color-surface-3)" }}
            />
          ) : (
            <p
              className="mt-1 font-mono text-3xl font-bold tracking-tight"
              style={{
                color: accent ? "var(--color-accent)" : "var(--color-text-primary)",
              }}
            >
              {value.toLocaleString()}
            </p>
          )}
        </div>
        <div
          className="rounded-lg p-2"
          style={{
            backgroundColor: accent
              ? "rgba(34, 211, 238, 0.1)"
              : "var(--color-surface-2)",
            color: accent ? "var(--color-accent)" : "var(--color-text-dim)",
          }}
        >
          {icon}
        </div>
      </div>
    </div>
  );
}

// Meeting Row Component
function MeetingRow({
  meeting,
  onClick,
  style,
}: {
  meeting: Meeting;
  onClick: () => void;
  style?: React.CSSProperties;
}) {
  const attendeeCount = meeting.people?.attendees?.length ?? 0;

  return (
    <button
      onClick={onClick}
      className="animate-fade-in-up flex w-full items-center gap-4 px-6 py-4 text-left transition-colors hover:bg-[var(--color-surface-2)]"
      style={style}
    >
      {/* Status indicator */}
      <div
        className="h-2 w-2 flex-shrink-0 rounded-full"
        style={{
          backgroundColor: meeting.valid_meeting
            ? "var(--color-success)"
            : "var(--color-text-dim)",
        }}
      />

      {/* Main content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3">
          <h3
            className="truncate font-medium"
            style={{ color: "var(--color-text-primary)" }}
          >
            {meeting.title || "Untitled Meeting"}
          </h3>
          {meeting.type && (
            <span
              className="flex-shrink-0 rounded-full px-2 py-0.5 font-mono text-xs uppercase"
              style={{
                backgroundColor: "var(--color-surface-3)",
                color: "var(--color-text-secondary)",
              }}
            >
              {meeting.type}
            </span>
          )}
        </div>

        {/* Meta info */}
        <div
          className="mt-1 flex items-center gap-4 text-sm"
          style={{ color: "var(--color-text-dim)" }}
        >
          <span className="font-mono">{formatDateTime(meeting.created_at)}</span>
          {attendeeCount > 0 && (
            <span className="flex items-center gap-1">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
              </svg>
              {attendeeCount}
            </span>
          )}
        </div>
      </div>

      {/* Time ago + chevron */}
      <div className="flex items-center gap-3">
        <span
          className="flex-shrink-0 font-mono text-xs"
          style={{ color: "var(--color-text-dim)" }}
        >
          {formatRelativeTime(meeting.created_at)}
        </span>
        <svg
          className="h-5 w-5 flex-shrink-0"
          style={{ color: "var(--color-text-dim)" }}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
        </svg>
      </div>
    </button>
  );
}

// Meeting Modal Component
function MeetingModal({
  meeting,
  loading,
  onClose,
}: {
  meeting: Meeting | null;
  loading: boolean;
  onClose: () => void;
}) {
  // Use normalized attendees from API, fallback to people.attendees
  const attendees = meeting?.attendees ?? meeting?.people?.attendees ?? [];
  const creator = meeting?.creator ?? meeting?.people?.creator;
  const calendarEvent = meeting?.google_calendar_event;
  const transcript = meeting?.transcript ?? [];
  const panels = meeting?.panels ?? [];
  // Use notes_text from API, fallback to existing fields
  const notes = meeting?.notes_text || meeting?.notes_markdown || meeting?.notes_plain;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.8)" }}
      onClick={onClose}
    >
      <div
        className="animate-fade-in-up max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: "var(--color-surface-1)",
          borderColor: "var(--color-border)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {loading || !meeting ? (
          <div className="flex items-center justify-center py-24">
            <div
              className="h-8 w-8 animate-spin rounded-full border-2 border-t-transparent"
              style={{ borderColor: "var(--color-accent)", borderTopColor: "transparent" }}
            />
          </div>
        ) : (
          <>
            {/* Modal Header */}
            <div
              className="flex items-start justify-between border-b p-6"
              style={{ borderColor: "var(--color-border)" }}
            >
              <div className="flex-1 pr-4">
                <div className="flex items-center gap-3 mb-2">
                  <div
                    className="h-3 w-3 flex-shrink-0 rounded-full"
                    style={{
                      backgroundColor: meeting.valid_meeting
                        ? "var(--color-success)"
                        : "var(--color-text-dim)",
                    }}
                  />
                  {meeting.type && (
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-xs uppercase"
                      style={{
                        backgroundColor: "var(--color-surface-3)",
                        color: "var(--color-text-secondary)",
                      }}
                    >
                      {meeting.type}
                    </span>
                  )}
                  {transcript.length > 0 && (
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-xs"
                      style={{
                        backgroundColor: "rgba(34, 211, 238, 0.1)",
                        color: "var(--color-accent)",
                      }}
                    >
                      {transcript.length} segments
                    </span>
                  )}
                </div>
                <h2
                  className="text-xl font-semibold"
                  style={{ color: "var(--color-text-primary)" }}
                >
                  {meeting.title || "Untitled Meeting"}
                </h2>
                <p
                  className="mt-1 font-mono text-sm"
                  style={{ color: "var(--color-text-dim)" }}
                >
                  {formatFullDate(meeting.created_at)}
                </p>
              </div>
              <button
                onClick={onClose}
                className="rounded-lg p-2 transition-colors hover:bg-[var(--color-surface-2)]"
                style={{ color: "var(--color-text-dim)" }}
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Modal Body */}
            <div className="max-h-[60vh] overflow-y-auto p-6">
              {/* Calendar Event Info */}
              {calendarEvent && (
                <div className="mb-6">
                  <h3
                    className="mb-2 text-sm font-semibold uppercase tracking-wider"
                    style={{ color: "var(--color-text-dim)" }}
                  >
                    Calendar Event
                  </h3>
                  <div
                    className="rounded-lg border p-4"
                    style={{
                      backgroundColor: "var(--color-surface-0)",
                      borderColor: "var(--color-border)",
                    }}
                  >
                    <p style={{ color: "var(--color-text-primary)" }}>
                      {calendarEvent.summary}
                    </p>
                    <p
                      className="mt-1 font-mono text-sm"
                      style={{ color: "var(--color-text-dim)" }}
                    >
                      {formatDateTime(calendarEvent.start.dateTime)} - {formatDateTime(calendarEvent.end.dateTime)}
                    </p>
                  </div>
                </div>
              )}

              {/* AI Panels (Summaries, Action Items, etc.) */}
              {panels.length > 0 && (
                <div className="mb-6">
                  {panels.map((panel) => (
                    <div key={panel.id} className="mb-4 last:mb-0">
                      <h3
                        className="mb-2 text-sm font-semibold uppercase tracking-wider"
                        style={{ color: "var(--color-accent)" }}
                      >
                        {panel.title}
                      </h3>
                      <div
                        className="rounded-lg border p-4 text-sm whitespace-pre-wrap leading-relaxed"
                        style={{
                          backgroundColor: "var(--color-surface-0)",
                          borderColor: "var(--color-border-accent)",
                          color: "var(--color-text-secondary)",
                        }}
                      >
                        {panel.content_text || "No content"}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Attendees */}
              {attendees.length > 0 && (
                <div className="mb-6">
                  <h3
                    className="mb-2 text-sm font-semibold uppercase tracking-wider"
                    style={{ color: "var(--color-text-dim)" }}
                  >
                    Attendees ({attendees.length})
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {attendees.map((person, i) => (
                      <span
                        key={i}
                        className="rounded-full px-3 py-1 text-sm"
                        style={{
                          backgroundColor: "var(--color-surface-2)",
                          color: "var(--color-text-secondary)",
                        }}
                      >
                        {person.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* User Notes */}
              {notes && (
                <div className="mb-6">
                  <h3
                    className="mb-2 text-sm font-semibold uppercase tracking-wider"
                    style={{ color: "var(--color-text-dim)" }}
                  >
                    Notes
                  </h3>
                  <div
                    className="rounded-lg border p-4 text-sm whitespace-pre-wrap leading-relaxed"
                    style={{
                      backgroundColor: "var(--color-surface-0)",
                      borderColor: "var(--color-border)",
                      color: "var(--color-text-secondary)",
                    }}
                  >
                    {notes}
                  </div>
                </div>
              )}

              {/* Transcript */}
              {transcript.length > 0 && (
                <div className="mb-6">
                  <h3
                    className="mb-2 text-sm font-semibold uppercase tracking-wider"
                    style={{ color: "var(--color-text-dim)" }}
                  >
                    Transcript
                  </h3>
                  <div
                    className="rounded-lg border max-h-80 overflow-y-auto"
                    style={{
                      backgroundColor: "var(--color-surface-0)",
                      borderColor: "var(--color-border)",
                    }}
                  >
                    {transcript.map((segment, i) => (
                      <div
                        key={segment.id || i}
                        className="border-b px-4 py-3 last:border-b-0"
                        style={{ borderColor: "var(--color-border)" }}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span
                            className="rounded px-1.5 py-0.5 font-mono text-xs"
                            style={{
                              backgroundColor: segment.source === "microphone"
                                ? "rgba(34, 211, 238, 0.1)"
                                : "var(--color-surface-2)",
                              color: segment.source === "microphone"
                                ? "var(--color-accent)"
                                : "var(--color-text-dim)",
                            }}
                          >
                            {segment.source === "microphone" ? "You" : "Other"}
                          </span>
                          <span
                            className="font-mono text-xs"
                            style={{ color: "var(--color-text-dim)" }}
                          >
                            {new Date(segment.start_timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <p
                          className="text-sm"
                          style={{ color: "var(--color-text-secondary)" }}
                        >
                          {segment.text}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* No content message */}
              {!notes && transcript.length === 0 && !calendarEvent && attendees.length === 0 && panels.length === 0 && (
                <div
                  className="py-8 text-center"
                  style={{ color: "var(--color-text-dim)" }}
                >
                  <p className="text-sm">No notes or transcript available for this meeting.</p>
                </div>
              )}

              {/* Meeting ID */}
              <div className="mt-6 pt-4 border-t" style={{ borderColor: "var(--color-border)" }}>
                <p className="font-mono text-xs" style={{ color: "var(--color-text-dim)" }}>
                  ID: {meeting.id}
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
