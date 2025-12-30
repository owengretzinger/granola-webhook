import { z } from "zod";
import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import {
  parseGranolaCache,
  cacheExists,
  getDocumentById,
  getTranscriptByDocumentId,
  extractNotesText,
  getDocumentPanels,
} from "~/server/granola/parser";
import { fetchTranscriptFromAPI, hasApiCredentials } from "~/server/granola/api";
import type { GranolaDocument, Person } from "~/server/granola/types";
import { getPersonDisplayName } from "~/server/granola/types";

/**
 * Normalize attendees to have consistent name/email structure
 */
function normalizeAttendees(attendees: Person[] | undefined): Array<{ name: string; email?: string }> {
  if (!attendees || !Array.isArray(attendees)) return [];

  return attendees.map((person) => ({
    name: getPersonDisplayName(person),
    email: person.email,
  }));
}

/**
 * Normalize creator to have consistent name/email structure
 */
function normalizeCreator(creator: Person | undefined): { name: string; email?: string } | undefined {
  if (!creator) return undefined;
  return {
    name: getPersonDisplayName(creator),
    email: creator.email,
  };
}

export const meetingsRouter = createTRPCRouter({
  /**
   * Get all meetings from Granola cache
   * Merges with webhook history from database
   */
  list: publicProcedure
    .input(
      z
        .object({
          limit: z.number().min(1).max(100).default(50),
          offset: z.number().min(0).default(0),
          search: z.string().optional(),
        })
        .optional()
    )
    .query(async ({ input }) => {
      // Parse Granola cache to get all documents
      let documents = parseGranolaCache();

      // Filter by search term if provided
      if (input?.search) {
        const searchLower = input.search.toLowerCase();
        documents = documents.filter(
          (doc) =>
            doc.title?.toLowerCase().includes(searchLower) ??
            doc.summary?.toLowerCase().includes(searchLower)
        );
      }

      // Sort by created_at descending (most recent first)
      documents.sort((a, b) => {
        const dateA = new Date(a.created_at).getTime();
        const dateB = new Date(b.created_at).getTime();
        return dateB - dateA;
      });

      // Apply pagination
      const total = documents.length;
      const offset = input?.offset ?? 0;
      const limit = input?.limit ?? 50;
      const paginated = documents.slice(offset, offset + limit);

      return {
        meetings: paginated,
        total,
        limit,
        offset,
        hasMore: offset + limit < total,
      };
    }),

  /**
   * Get a single meeting by ID with transcript, notes, and AI panels
   * Falls back to Granola API for transcripts not in local cache
   */
  get: publicProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ input }) => {
      const document = getDocumentById(input.id);
      if (!document) return null;

      // Get transcript segments from local cache first
      let transcript = getTranscriptByDocumentId(input.id);

      // If no transcript in cache and API credentials exist, fetch from API
      if (transcript.length === 0 && hasApiCredentials()) {
        console.log(`[API] Fetching transcript for ${input.id} from Granola API...`);
        transcript = await fetchTranscriptFromAPI(input.id);
        if (transcript.length > 0) {
          console.log(`[API] Got ${transcript.length} segments from API`);
        }
      }

      // Get AI-generated panels (summaries, action items, etc.)
      const rawPanels = getDocumentPanels(input.id);
      const panels = rawPanels.map((panel) => ({
        id: panel.id,
        title: panel.title,
        content_text: extractNotesText(panel.content) ?? "",
        template_slug: panel.template_slug,
        created_at: panel.created_at,
      }));

      // Extract user's manual notes text
      const notesText = extractNotesText(document.notes);
      const notes_text =
        (document.notes_plain && document.notes_plain.trim()) ||
        (document.notes_markdown && document.notes_markdown.trim()) ||
        notesText;

      // Normalize attendees and creator
      const attendees = normalizeAttendees(document.people?.attendees);
      const creator = normalizeCreator(document.people?.creator);

      return {
        ...document,
        // AI-generated panels
        panels,
        // User's manual notes (extracted text)
        notes_text,
        // Transcript segments
        transcript,
        // Normalized people data
        attendees,
        creator,
      };
    }),

  /**
   * Get statistics about meetings
   */
  stats: publicProcedure.query(async ({ ctx }) => {
    const documents = parseGranolaCache();

    // Count by type
    const byType: Record<string, number> = {};
    documents.forEach((doc) => {
      const type = doc.type ?? "unknown";
      byType[type] = (byType[type] ?? 0) + 1;
    });

    // Count valid meetings
    const validMeetings = documents.filter((doc) => doc.valid_meeting).length;

    // Get webhook stats from database
    const webhooksTotal = await ctx.db.webhook.count();
    const webhooksToday = await ctx.db.webhook.count({
      where: {
        receivedAt: {
          gte: new Date(new Date().setHours(0, 0, 0, 0)),
        },
      },
    });

    return {
      totalMeetings: documents.length,
      validMeetings,
      byType,
      webhooksReceived: webhooksTotal,
      webhooksToday,
      cacheExists: cacheExists(),
      apiAvailable: hasApiCredentials(),
    };
  }),

  /**
   * Get recent webhooks from database
   */
  recentWebhooks: publicProcedure
    .input(
      z
        .object({
          limit: z.number().min(1).max(100).default(20),
        })
        .optional()
    )
    .query(async ({ ctx, input }) => {
      const webhooks = await ctx.db.webhook.findMany({
        orderBy: { receivedAt: "desc" },
        take: input?.limit ?? 20,
      });

      return webhooks.map((w) => ({
        ...w,
        payload: JSON.parse(w.payload) as GranolaDocument,
      }));
    }),
});
