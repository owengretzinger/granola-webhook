/**
 * Webhook endpoint to receive webhooks from Granola daemon
 * POST /api/webhook
 */

import { NextResponse } from "next/server";
import { db } from "~/server/db";
import type { WebhookPayload } from "~/server/granola/types";
import { broadcast } from "~/server/sse";

export async function POST(request: Request) {
  try {
    const payload = (await request.json()) as WebhookPayload;

    // Validate payload
    if (!payload.event || !payload.data) {
      return NextResponse.json(
        { error: "Invalid webhook payload" },
        { status: 400 }
      );
    }

    // Store in database
    const webhook = await db.webhook.create({
      data: {
        documentId: payload.data.id,
        documentTitle: payload.data.title ?? null,
        documentType: payload.data.type ?? null,
        validMeeting: payload.data.valid_meeting ?? null,
        payload: JSON.stringify(payload),
      },
    });

    console.log(
      `[Webhook] Received: ${payload.data.title} (${payload.data.id})`
    );

    // Broadcast to SSE clients
    broadcast({
      type: "new_webhook",
      webhook: {
        id: webhook.id,
        documentId: webhook.documentId,
        documentTitle: webhook.documentTitle,
        documentType: webhook.documentType,
        receivedAt: webhook.receivedAt,
      },
    });

    return NextResponse.json({ success: true, id: webhook.id });
  } catch (error) {
    console.error("[Webhook] Error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
