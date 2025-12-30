/**
 * Parser for Granola's double-encoded cache-v3.json file
 */

import { readFileSync, existsSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import type {
  GranolaCache,
  GranolaCacheInner,
  GranolaDocument,
  TranscriptSegment,
  DocumentPanel,
} from "./types";

const DEFAULT_CACHE_PATH = join(
  homedir(),
  "Library/Application Support/Granola/cache-v3.json"
);

export function getGranolaCachePath(): string {
  return DEFAULT_CACHE_PATH;
}

export function cacheExists(): boolean {
  return existsSync(DEFAULT_CACHE_PATH);
}

// Cache the parsed data to avoid re-parsing on every call
let cachedData: { state: GranolaCacheInner["state"]; timestamp: number } | null = null;
const CACHE_TTL = 2000; // 2 seconds - allows polling to get fresh data

function getParsedCache(): GranolaCacheInner["state"] | null {
  // Check if cache is still valid
  if (cachedData && Date.now() - cachedData.timestamp < CACHE_TTL) {
    return cachedData.state;
  }

  if (!cacheExists()) {
    console.warn("Granola cache file not found:", DEFAULT_CACHE_PATH);
    return null;
  }

  try {
    const fileContent = readFileSync(DEFAULT_CACHE_PATH, "utf-8");
    const outerData: GranolaCache = JSON.parse(fileContent);

    if (!outerData.cache) {
      throw new Error('Invalid cache format: missing "cache" key');
    }

    const innerData: GranolaCacheInner = JSON.parse(outerData.cache);
    cachedData = { state: innerData.state ?? {}, timestamp: Date.now() };
    return cachedData.state;
  } catch (error) {
    console.error("Error parsing Granola cache:", error);
    return null;
  }
}

/**
 * Parse the double-encoded cache file
 * Returns all documents from Granola
 */
export function parseGranolaCache(): GranolaDocument[] {
  const state = getParsedCache();
  if (!state) return [];

  const documents = state.documents ?? {};

  // Convert to array and add IDs
  return Object.entries(documents).map(([id, doc]) => ({
    ...doc,
    id,
  }));
}

/**
 * Get a specific document by ID with its transcript
 */
export function getDocumentById(documentId: string): GranolaDocument | null {
  const state = getParsedCache();
  if (!state) return null;

  const documents = state.documents ?? {};
  const doc = documents[documentId];
  if (!doc) return null;

  return { ...doc, id: documentId };
}

/**
 * Get transcript segments for a document
 * Transcripts are stored as arrays keyed by document ID
 */
export function getTranscriptByDocumentId(documentId: string): TranscriptSegment[] {
  const state = getParsedCache();
  if (!state) return [];

  const transcripts = state.transcripts ?? {};
  const transcript = transcripts[documentId];

  // Transcript is an array of segments
  if (Array.isArray(transcript)) {
    return transcript as TranscriptSegment[];
  }

  return [];
}

/**
 * Format transcript segments into readable text
 */
export function formatTranscript(segments: TranscriptSegment[]): string {
  if (!segments.length) return "";

  return segments
    .map((seg) => {
      const source = seg.source === "microphone" ? "You" : "Other";
      return `[${source}] ${seg.text}`;
    })
    .join("\n");
}

/**
 * Get AI-generated panels (summaries, action items, etc.) for a document
 */
export function getDocumentPanels(documentId: string): DocumentPanel[] {
  const state = getParsedCache();
  if (!state) return [];

  const documentPanels = state.documentPanels ?? {};
  const panels = documentPanels[documentId];

  if (!panels || typeof panels !== "object") return [];

  // Convert from Record<panelId, Panel> to array, filtering deleted panels
  return Object.values(panels).filter(
    (panel) => panel && !panel.deleted_at
  ) as DocumentPanel[];
}

/**
 * Extract plain text from ProseMirror/TipTap notes structure
 * Granola stores notes as { type: "doc", content: [...] }
 */
export function extractNotesText(notes: unknown): string | null {
  if (!notes || typeof notes !== "object") return null;

  const notesObj = notes as { type?: string; content?: unknown[] };

  // If it's a string, return directly
  if (typeof notes === "string") return notes;

  // If it's the ProseMirror doc format
  if (notesObj.type === "doc" && Array.isArray(notesObj.content)) {
    return extractTextFromNodes(notesObj.content);
  }

  return null;
}

/**
 * Recursively extract text from ProseMirror nodes
 * Handles headings, paragraphs, lists, and nested content
 */
function extractTextFromNodes(nodes: unknown[], depth = 0): string {
  const lines: string[] = [];

  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;

    const n = node as {
      type?: string;
      text?: string;
      content?: unknown[];
      attrs?: { level?: number };
    };

    // Text node - return the text directly
    if (n.type === "text" && typeof n.text === "string") {
      return n.text;
    }

    // Handle different block types
    if (Array.isArray(n.content)) {
      const innerText = n.content
        .map((child) => {
          if (!child || typeof child !== "object") return "";
          const c = child as { type?: string; text?: string; content?: unknown[] };
          if (c.type === "text" && typeof c.text === "string") {
            return c.text;
          }
          if (Array.isArray(c.content)) {
            return extractTextFromNodes(c.content, depth + 1);
          }
          return "";
        })
        .join("");

      if (innerText) {
        // Add formatting based on node type
        switch (n.type) {
          case "heading":
            lines.push(`\n${innerText}\n`);
            break;
          case "listItem":
            lines.push(`${"  ".repeat(depth)}• ${innerText}`);
            break;
          case "paragraph":
          default:
            lines.push(innerText);
            break;
        }
      }
    }

    // Handle list containers (bulletList, orderedList)
    if ((n.type === "bulletList" || n.type === "orderedList") && Array.isArray(n.content)) {
      const listText = extractTextFromNodes(n.content, depth);
      if (listText) {
        lines.push(listText);
      }
    }
  }

  return lines.join("\n").trim();
}
