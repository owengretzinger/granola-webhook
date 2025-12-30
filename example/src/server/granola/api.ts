/**
 * Granola API client for fetching data not in local cache
 * Based on reverse-engineered API: https://github.com/getprobo/reverse-engineering-granola-api
 */

import { readFileSync, writeFileSync, existsSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import type { TranscriptSegment, GranolaDocument } from "./types";

const CREDENTIALS_PATH = join(
  homedir(),
  "Library/Application Support/Granola/supabase.json"
);

const API_BASE = "https://api.granola.ai";
const USER_AGENT = "Granola/5.354.0";
const CLIENT_VERSION = "5.354.0";

interface WorkOSTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  obtained_at: number;
  token_type: string;
  session_id: string;
  external_id: string;
  sign_in_method: string;
}

interface SupabaseCredentials {
  session_id: string;
  user_info: unknown;
  workos_tokens: string; // JSON-encoded WorkOSTokens
}

// Cache tokens in memory to avoid file reads
let cachedTokens: WorkOSTokens | null = null;
let tokensCacheTime = 0;
const TOKEN_CACHE_TTL = 30000; // 30 seconds

/**
 * Read Granola credentials from local file
 */
function getCredentials(): WorkOSTokens | null {
  // Use cached tokens if fresh
  if (cachedTokens && Date.now() - tokensCacheTime < TOKEN_CACHE_TTL) {
    return cachedTokens;
  }

  if (!existsSync(CREDENTIALS_PATH)) {
    console.warn("Granola credentials not found:", CREDENTIALS_PATH);
    return null;
  }

  try {
    const content = readFileSync(CREDENTIALS_PATH, "utf-8");
    const creds: SupabaseCredentials = JSON.parse(content);
    const tokens: WorkOSTokens = JSON.parse(creds.workos_tokens);

    cachedTokens = tokens;
    tokensCacheTime = Date.now();

    return tokens;
  } catch (error) {
    console.error("Error reading Granola credentials:", error);
    return null;
  }
}

/**
 * Check if access token is expired
 */
function isTokenExpired(tokens: WorkOSTokens): boolean {
  const expiresAt = tokens.obtained_at + tokens.expires_in * 1000;
  // Add 5 minute buffer
  return Date.now() > expiresAt - 300000;
}

/**
 * Refresh the access token using WorkOS
 * Note: Refresh tokens are single-use - must save the new one immediately
 */
async function refreshAccessToken(tokens: WorkOSTokens): Promise<WorkOSTokens | null> {
  try {
    const response = await fetch("https://api.workos.com/user_management/authenticate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: tokens.external_id,
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
      }),
    });

    if (!response.ok) {
      console.error("Token refresh failed:", response.status);
      return null;
    }

    const newTokens = await response.json() as {
      access_token: string;
      refresh_token: string;
      expires_in: number;
      token_type: string;
    };

    // Update tokens with new values
    const updatedTokens: WorkOSTokens = {
      ...tokens,
      access_token: newTokens.access_token,
      refresh_token: newTokens.refresh_token,
      expires_in: newTokens.expires_in,
      obtained_at: Date.now(),
      token_type: newTokens.token_type,
    };

    // Save to file immediately (refresh tokens are single-use!)
    const content = readFileSync(CREDENTIALS_PATH, "utf-8");
    const creds: SupabaseCredentials = JSON.parse(content);
    creds.workos_tokens = JSON.stringify(updatedTokens);
    writeFileSync(CREDENTIALS_PATH, JSON.stringify(creds, null, 2));

    // Update cache
    cachedTokens = updatedTokens;
    tokensCacheTime = Date.now();

    return updatedTokens;
  } catch (error) {
    console.error("Error refreshing token:", error);
    return null;
  }
}

/**
 * Get a valid access token, refreshing if necessary
 */
async function getAccessToken(): Promise<string | null> {
  let tokens = getCredentials();
  if (!tokens) return null;

  if (isTokenExpired(tokens)) {
    console.log("Access token expired, refreshing...");
    tokens = await refreshAccessToken(tokens);
    if (!tokens) return null;
  }

  return tokens.access_token;
}

/**
 * Make an authenticated API request to Granola
 */
async function apiRequest<T>(
  endpoint: string,
  body: Record<string, unknown>
): Promise<T | null> {
  const token = await getAccessToken();
  if (!token) {
    console.error("No valid access token available");
    return null;
  }

  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
        "X-Client-Version": CLIENT_VERSION,
        "Accept-Encoding": "gzip",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      if (response.status === 404) {
        // Resource doesn't exist (e.g., no transcript)
        return null;
      }
      console.error(`API request failed: ${response.status} ${response.statusText}`);
      return null;
    }

    return await response.json() as T;
  } catch (error) {
    console.error("API request error:", error);
    return null;
  }
}

/**
 * Fetch transcript for a document from Granola API
 * Falls back to API when local cache doesn't have the transcript
 */
export async function fetchTranscriptFromAPI(
  documentId: string
): Promise<TranscriptSegment[]> {
  const segments = await apiRequest<TranscriptSegment[]>(
    "/v1/get-document-transcript",
    { document_id: documentId }
  );

  return segments ?? [];
}

/**
 * Fetch documents from Granola API
 */
export async function fetchDocumentsFromAPI(
  limit = 100,
  offset = 0
): Promise<GranolaDocument[]> {
  const response = await apiRequest<{ documents: GranolaDocument[] }>(
    "/v2/get-documents",
    {
      limit,
      offset,
      include_last_viewed_panel: true,
    }
  );

  return response?.documents ?? [];
}

/**
 * Fetch a batch of documents by ID
 */
export async function fetchDocumentsBatchFromAPI(
  documentIds: string[]
): Promise<GranolaDocument[]> {
  const response = await apiRequest<{ documents: GranolaDocument[] }>(
    "/v1/get-documents-batch",
    {
      document_ids: documentIds,
      include_last_viewed_panel: true,
    }
  );

  return response?.documents ?? [];
}

/**
 * Check if Granola API credentials are available
 */
export function hasApiCredentials(): boolean {
  return existsSync(CREDENTIALS_PATH);
}
