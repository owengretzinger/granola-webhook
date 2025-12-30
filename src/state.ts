/**
 * SQLite state management for tracking seen documents and webhook queue
 */

import Database from 'better-sqlite3';
import { mkdirSync } from 'fs';
import { dirname } from 'path';
import type { GranolaDocument, WebhookQueueItem, SeenDocument } from './types';

export class StateManager {
  private db: Database.Database;

  constructor(private dbPath: string) {
    // Ensure directory exists
    mkdirSync(dirname(dbPath), { recursive: true });

    // Initialize database
    this.db = new Database(dbPath);
    this.initDatabase();
  }

  private initDatabase(): void {
    // Enable WAL mode for better concurrency
    this.db.pragma('journal_mode = WAL');

    // Create tables
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS seen_documents (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        title TEXT,
        first_seen_at TEXT DEFAULT CURRENT_TIMESTAMP,
        last_webhook_sent_at TEXT,
        webhook_status TEXT,
        retry_count INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS webhook_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        document_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        webhook_url TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        attempts INTEGER DEFAULT 0,
        last_attempt_at TEXT,
        next_retry_at TEXT,
        error_message TEXT,
        FOREIGN KEY (document_id) REFERENCES seen_documents(id)
      );

      CREATE INDEX IF NOT EXISTS idx_webhook_queue_next_retry
      ON webhook_queue(next_retry_at);

      CREATE INDEX IF NOT EXISTS idx_seen_documents_status
      ON seen_documents(webhook_status);
    `);
  }

  /**
   * Get all seen document IDs
   */
  getSeenDocumentIds(): Set<string> {
    const stmt = this.db.prepare('SELECT id FROM seen_documents');
    const rows = stmt.all() as { id: string }[];
    return new Set(rows.map((row) => row.id));
  }

  /**
   * Mark a document as seen
   */
  markDocumentSeen(doc: GranolaDocument): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO seen_documents
      (id, created_at, updated_at, title, first_seen_at)
      VALUES (?, ?, ?, ?, COALESCE(
        (SELECT first_seen_at FROM seen_documents WHERE id = ?),
        CURRENT_TIMESTAMP
      ))
    `);

    stmt.run(
      doc.id,
      doc.created_at,
      doc.updated_at,
      doc.title || null,
      doc.id // For COALESCE subquery
    );
  }

  /**
   * Add webhook to delivery queue
   */
  enqueueWebhook(documentId: string, payload: object, webhookUrl: string): void {
    const stmt = this.db.prepare(`
      INSERT INTO webhook_queue
      (document_id, payload, webhook_url, next_retry_at)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    `);

    stmt.run(documentId, JSON.stringify(payload), webhookUrl);
  }

  /**
   * Get pending webhooks ready to be sent
   */
  getPendingWebhooks(limit: number = 10): WebhookQueueItem[] {
    const stmt = this.db.prepare(`
      SELECT id, document_id, payload, webhook_url, attempts,
             created_at, last_attempt_at, next_retry_at, error_message
      FROM webhook_queue
      WHERE datetime(next_retry_at) <= datetime('now')
      ORDER BY next_retry_at
      LIMIT ?
    `);

    return stmt.all(limit) as WebhookQueueItem[];
  }

  /**
   * Mark webhook as successfully delivered
   */
  markWebhookSuccess(queueId: number): void {
    const transaction = this.db.transaction(() => {
      // Get document ID
      const getDoc = this.db.prepare(
        'SELECT document_id FROM webhook_queue WHERE id = ?'
      );
      const result = getDoc.get(queueId) as { document_id: string } | undefined;

      if (result) {
        // Update document status
        const updateDoc = this.db.prepare(`
          UPDATE seen_documents
          SET last_webhook_sent_at = CURRENT_TIMESTAMP,
              webhook_status = 'success'
          WHERE id = ?
        `);
        updateDoc.run(result.document_id);
      }

      // Remove from queue
      const deleteQueue = this.db.prepare('DELETE FROM webhook_queue WHERE id = ?');
      deleteQueue.run(queueId);
    });

    transaction();
  }

  /**
   * Schedule webhook for retry
   */
  markWebhookRetry(queueId: number, errorMsg: string, retryDelaySeconds: number): void {
    const stmt = this.db.prepare(`
      UPDATE webhook_queue
      SET attempts = attempts + 1,
          last_attempt_at = CURRENT_TIMESTAMP,
          next_retry_at = datetime(CURRENT_TIMESTAMP, '+' || ? || ' seconds'),
          error_message = ?
      WHERE id = ?
    `);

    stmt.run(retryDelaySeconds, errorMsg, queueId);
  }

  /**
   * Mark webhook as permanently failed
   */
  markWebhookFailed(queueId: number, errorMsg: string): void {
    const transaction = this.db.transaction(() => {
      // Get document ID
      const getDoc = this.db.prepare(
        'SELECT document_id FROM webhook_queue WHERE id = ?'
      );
      const result = getDoc.get(queueId) as { document_id: string } | undefined;

      if (result) {
        // Update document status
        const updateDoc = this.db.prepare(`
          UPDATE seen_documents
          SET webhook_status = 'failed'
          WHERE id = ?
        `);
        updateDoc.run(result.document_id);
      }

      // Remove from queue (could move to dead letter queue here)
      const deleteQueue = this.db.prepare('DELETE FROM webhook_queue WHERE id = ?');
      deleteQueue.run(queueId);
    });

    transaction();
  }

  /**
   * Get statistics for monitoring
   */
  getStats(): {
    documents_seen: number;
    webhooks_pending: number;
    webhooks_success_24h: number;
    webhooks_failed_24h: number;
  } {
    const docs = this.db
      .prepare('SELECT COUNT(*) as count FROM seen_documents')
      .get() as { count: number };

    const pending = this.db
      .prepare('SELECT COUNT(*) as count FROM webhook_queue')
      .get() as { count: number };

    const success = this.db
      .prepare(`
        SELECT COUNT(*) as count FROM seen_documents
        WHERE webhook_status = 'success'
        AND datetime(last_webhook_sent_at) > datetime('now', '-24 hours')
      `)
      .get() as { count: number };

    const failed = this.db
      .prepare(`
        SELECT COUNT(*) as count FROM seen_documents
        WHERE webhook_status = 'failed'
        AND datetime(first_seen_at) > datetime('now', '-24 hours')
      `)
      .get() as { count: number };

    return {
      documents_seen: docs.count,
      webhooks_pending: pending.count,
      webhooks_success_24h: success.count,
      webhooks_failed_24h: failed.count,
    };
  }

  /**
   * Close database connection
   */
  close(): void {
    this.db.close();
  }
}
