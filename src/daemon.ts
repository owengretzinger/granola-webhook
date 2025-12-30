/**
 * Main daemon orchestration
 * Watches Granola cache file and sends webhooks for new documents
 */

import chokidar, { FSWatcher } from 'chokidar';
import { GranolaCacheParser } from './parser';
import { StateManager } from './state';
import { WebhookDelivery } from './webhook';
import type { Config, GranolaDocument, WebhookPayload } from './types';

export class GranolaDaemon {
  private parser: GranolaCacheParser;
  private state: StateManager;
  private webhookDelivery: WebhookDelivery;
  private config: Config;
  private watcher?: FSWatcher;
  private running: boolean = false;
  private debounceTimer?: NodeJS.Timeout;
  private processingCache: boolean = false;

  constructor(config: Config) {
    this.config = config;
    this.parser = new GranolaCacheParser(config.cache_file!);
    this.state = new StateManager(config.state_db!);
    this.webhookDelivery = new WebhookDelivery(config.retry);
  }

  /**
   * Start the daemon
   */
  async start(): Promise<void> {
    if (this.running) {
      console.log('[Daemon] Already running');
      return;
    }

    this.running = true;
    console.log('[Daemon] Starting Granola Webhook Daemon...');
    console.log(`[Daemon] Watching: ${this.config.cache_file}`);
    console.log(`[Daemon] State DB: ${this.config.state_db}`);

    // Setup file watcher
    this.watcher = chokidar.watch(this.config.cache_file!, {
      persistent: true,
      ignoreInitial: true, // Don't process on startup
      usePolling: false,
      awaitWriteFinish: {
        stabilityThreshold: 500,
        pollInterval: 100,
      },
      atomic: true,
    });

    this.watcher
      .on('change', () => {
        this.handleCacheChange();
      })
      .on('error', (error) => {
        console.error('[Daemon] Watcher error:', error);
      })
      .on('ready', () => {
        console.log('[Daemon] ✓ File watcher ready');
        console.log('[Daemon] Daemon is running. Press Ctrl+C to stop.');
      });

    // Start webhook delivery worker
    this.startWebhookWorker();
  }

  /**
   * Stop the daemon
   */
  async stop(): Promise<void> {
    if (!this.running) {
      return;
    }

    console.log('[Daemon] Stopping...');
    this.running = false;

    if (this.watcher) {
      await this.watcher.close();
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.state.close();
    console.log('[Daemon] Stopped');
  }

  /**
   * Handle cache file change with debouncing
   */
  private handleCacheChange(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    const debounceMs = (this.config.debounce_seconds ?? 5) * 1000;

    this.debounceTimer = setTimeout(() => {
      this.processCacheChanges();
    }, debounceMs);
  }

  /**
   * Process cache file changes
   */
  private async processCacheChanges(): Promise<void> {
    if (this.processingCache) {
      console.log('[Daemon] Already processing cache, skipping...');
      return;
    }

    this.processingCache = true;

    try {
      console.log('[Daemon] Processing cache changes...');

      // Get seen document IDs
      const seenIds = this.state.getSeenDocumentIds();

      // Parse and find new documents
      const newDocs = this.parser.getNewDocuments(seenIds);

      if (newDocs.length === 0) {
        console.log('[Daemon] No new documents found');
        return;
      }

      console.log(`[Daemon] Found ${newDocs.length} new documents`);

      for (const doc of newDocs) {
        // Apply filters
        if (!this.shouldProcessDocument(doc)) {
          console.log(`[Daemon] Skipping document ${doc.id} (filtered out)`);
          continue;
        }

        console.log(`[Daemon] Processing new document: ${doc.title} (${doc.id})`);

        // Mark as seen
        this.state.markDocumentSeen(doc);

        // Build payload
        const payload = this.buildWebhookPayload(doc);

        // Enqueue for each enabled webhook
        for (const webhookConfig of this.config.webhooks) {
          if (webhookConfig.enabled !== false) {
            console.log(`[Daemon] Enqueueing webhook to ${webhookConfig.name}`);
            this.state.enqueueWebhook(doc.id, payload, webhookConfig.url);
          }
        }
      }
    } catch (error) {
      console.error('[Daemon] Error processing cache changes:', error);
    } finally {
      this.processingCache = false;
    }
  }

  /**
   * Check if document should be processed based on filters
   */
  private shouldProcessDocument(doc: GranolaDocument): boolean {
    const filters = this.config.filters;
    if (!filters) {
      return true;
    }

    // Check valid_meetings_only
    if (filters.valid_meetings_only && !doc.valid_meeting) {
      return false;
    }

    // Check document_types
    if (filters.document_types && !filters.document_types.includes(doc.type)) {
      return false;
    }

    // Check min_age_seconds
    if (filters.min_age_seconds) {
      const createdAt = new Date(doc.created_at).getTime();
      const now = Date.now();
      const ageSeconds = (now - createdAt) / 1000;
      if (ageSeconds < filters.min_age_seconds) {
        return false;
      }
    }

    // Check required fields
    if (filters.require_fields) {
      for (const field of filters.require_fields) {
        if (!(field in doc) || doc[field] === null || doc[field] === undefined) {
          return false;
        }
      }
    }

    // Check exclude_title_patterns
    if (filters.exclude_title_patterns && doc.title) {
      for (const pattern of filters.exclude_title_patterns) {
        const regex = new RegExp(pattern);
        if (regex.test(doc.title)) {
          return false;
        }
      }
    }

    return true;
  }

  /**
   * Build webhook payload
   */
  private buildWebhookPayload(doc: GranolaDocument): WebhookPayload {
    return {
      event: 'granola.document.created',
      timestamp: new Date().toISOString(),
      version: '1.0',
      data: doc,
    };
  }

  /**
   * Background worker to process webhook queue
   */
  private async startWebhookWorker(): Promise<void> {
    const processQueue = async () => {
      if (!this.running) {
        return;
      }

      try {
        const maxConcurrent = this.config.max_concurrent_webhooks ?? 3;
        const pending = this.state.getPendingWebhooks(maxConcurrent);

        if (pending.length > 0) {
          console.log(`[Daemon] Processing ${pending.length} pending webhooks`);

          // Process webhooks in parallel
          const promises = pending.map((webhook) => this.deliverWebhook(webhook));
          await Promise.allSettled(promises);
        }
      } catch (error) {
        console.error('[Daemon] Error in webhook worker:', error);
      }

      // Schedule next iteration
      if (this.running) {
        setTimeout(processQueue, 10000); // Check every 10 seconds
      }
    };

    // Start the worker
    processQueue();
  }

  /**
   * Deliver a single webhook
   */
  private async deliverWebhook(webhook: {
    id: number;
    document_id: string;
    payload: string;
    webhook_url: string;
    attempts: number;
  }): Promise<void> {
    const payload: WebhookPayload = JSON.parse(webhook.payload);

    // Find webhook config
    const webhookConfig = this.config.webhooks.find((w) => w.url === webhook.webhook_url);
    if (!webhookConfig) {
      console.error(`[Daemon] Webhook config not found for ${webhook.webhook_url}`);
      return;
    }

    try {
      const result = await this.webhookDelivery.sendWebhook(webhookConfig, payload);

      if (result.success) {
        // Success!
        this.state.markWebhookSuccess(webhook.id);
      } else if (result.shouldRetry) {
        // Schedule retry
        if (this.webhookDelivery.shouldRetry(webhook.attempts)) {
          const delay = this.webhookDelivery.calculateRetryDelay(webhook.attempts);
          console.log(
            `[Daemon] Scheduling retry for webhook ${webhook.id} in ${delay}s (attempt ${webhook.attempts + 1})`
          );
          this.state.markWebhookRetry(webhook.id, result.error ?? 'Unknown error', delay);
        } else {
          // Max retries exceeded
          console.error(`[Daemon] Max retries exceeded for webhook ${webhook.id}`);
          this.state.markWebhookFailed(webhook.id, 'Max retries exceeded');
        }
      } else {
        // Permanent failure
        console.error(`[Daemon] Permanent failure for webhook ${webhook.id}: ${result.error}`);
        this.state.markWebhookFailed(webhook.id, result.error ?? 'Unknown error');
      }
    } catch (error) {
      console.error(`[Daemon] Unexpected error delivering webhook ${webhook.id}:`, error);
      // Don't retry on unexpected errors
      this.state.markWebhookFailed(
        webhook.id,
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  /**
   * Get daemon statistics
   */
  getStats() {
    return this.state.getStats();
  }
}
