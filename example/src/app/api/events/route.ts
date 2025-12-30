/**
 * Server-Sent Events endpoint for real-time updates
 * GET /api/events
 */

import { sseClients, initFileWatcher } from "~/server/sse";

// Force Node.js runtime for proper streaming support
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  // Initialize file watcher on first SSE connection
  initFileWatcher();

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      // Send initial connection message
      controller.enqueue(
        encoder.encode(`data: ${JSON.stringify({ type: "connected" })}\n\n`)
      );

      // Create a writer-like object for the broadcast system
      const client = {
        send: (data: string) => {
          try {
            controller.enqueue(encoder.encode(`data: ${data}\n\n`));
          } catch {
            // Client disconnected
          }
        },
        close: () => {
          try {
            controller.close();
          } catch {
            // Already closed
          }
        },
      };

      // Add to connected clients
      sseClients.add(client);

      // Heartbeat every 15 seconds
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ type: "heartbeat" })}\n\n`)
          );
        } catch {
          clearInterval(heartbeat);
          sseClients.delete(client);
        }
      }, 15000);

      // Note: Cleanup happens via heartbeat failure when client disconnects
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
