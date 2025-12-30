/**
 * Shared SSE client management and file watching
 */

import { watch, type FSWatcher } from "chokidar";
import { homedir } from "os";
import { join } from "path";

export interface SSEClient {
  send: (data: string) => void;
  close: () => void;
}

// Global state for SSE and file watcher
const globalForSSE = globalThis as unknown as {
  sseClients: Set<SSEClient> | undefined;
  fileWatcher: FSWatcher | undefined;
  fileWatcherInitialized: boolean | undefined;
};

export const sseClients =
  globalForSSE.sseClients ?? new Set<SSEClient>();

if (typeof globalThis !== "undefined") {
  globalForSSE.sseClients = sseClients;
}

/**
 * Broadcast a message to all connected SSE clients
 */
export function broadcast(message: object) {
  const data = JSON.stringify(message);

  sseClients.forEach((client) => {
    try {
      client.send(data);
    } catch (e) {
      console.error("Error writing to SSE client:", e);
      sseClients.delete(client);
    }
  });
}

/**
 * Initialize file watcher for Granola cache
 * Only initializes once per server instance
 */
export function initFileWatcher() {
  if (globalForSSE.fileWatcherInitialized) {
    return;
  }

  const cachePath = join(
    homedir(),
    "Library/Application Support/Granola/cache-v3.json"
  );

  console.log("[FileWatcher] Starting to watch:", cachePath);

  try {
    const watcher = watch(cachePath, {
      persistent: true,
      ignoreInitial: true,
      awaitWriteFinish: {
        stabilityThreshold: 500,
        pollInterval: 100,
      },
    });

    watcher.on("change", (path) => {
      console.log("[FileWatcher] Cache file changed:", path);
      broadcast({ type: "cache_updated", timestamp: new Date().toISOString() });
    });

    watcher.on("error", (error) => {
      console.error("[FileWatcher] Error:", error);
    });

    globalForSSE.fileWatcher = watcher;
    globalForSSE.fileWatcherInitialized = true;

    console.log("[FileWatcher] Initialized successfully");
  } catch (error) {
    console.error("[FileWatcher] Failed to initialize:", error);
  }
}
