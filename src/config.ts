/**
 * Configuration loading and validation
 */

import { readFileSync, existsSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { join, dirname } from 'path';
import { mkdirSync } from 'fs';
import { z } from 'zod';
import type { Config } from './types';

// Zod schema for configuration validation
const WebhookConfigSchema = z.object({
  name: z.string(),
  url: z.string().url(),
  enabled: z.boolean().optional().default(true),
  timeout: z.number().optional().default(30000),
  headers: z.record(z.string()).optional().default({}),
});

const FilterConfigSchema = z.object({
  document_types: z.array(z.string()).optional(),
  valid_meetings_only: z.boolean().optional().default(false),
  min_age_seconds: z.number().optional().default(0),
  require_fields: z.array(z.string()).optional(),
  exclude_title_patterns: z.array(z.string()).optional(),
});

const PayloadConfigSchema = z.object({
  format: z.enum(['full', 'minimal', 'custom']).optional().default('full'),
  include_fields: z.array(z.string()).optional(),
  template: z.string().optional(),
});

const RetryConfigSchema = z.object({
  max_attempts: z.number().optional().default(5),
  initial_delay: z.number().optional().default(60),
  max_delay: z.number().optional().default(3600),
  backoff_multiplier: z.number().optional().default(2),
  retry_status_codes: z.array(z.number()).optional().default([429, 500, 502, 503, 504]),
});

const LoggingConfigSchema = z.object({
  level: z.enum(['DEBUG', 'INFO', 'WARNING', 'ERROR']).optional().default('INFO'),
  file: z.string().optional(),
  max_size_mb: z.number().optional().default(10),
  backup_count: z.number().optional().default(3),
});

const ConfigSchema = z.object({
  cache_file: z.string().optional(),
  webhooks: z.array(WebhookConfigSchema).min(1, 'At least one webhook must be configured'),
  filters: FilterConfigSchema.optional(),
  payload: PayloadConfigSchema.optional(),
  retry: RetryConfigSchema.optional(),
  state_db: z.string().optional(),
  logging: LoggingConfigSchema.optional(),
  debounce_seconds: z.number().optional().default(5),
  max_concurrent_webhooks: z.number().optional().default(3),
});

export class ConfigManager {
  private static DEFAULT_CONFIG_PATH = join(homedir(), '.config/granola-webhook/config.json');
  private static DEFAULT_CACHE_PATH = join(
    homedir(),
    'Library/Application Support/Granola/cache-v3.json'
  );
  private static DEFAULT_STATE_DB_PATH = join(
    homedir(),
    '.local/share/granola-webhook/state.db'
  );

  /**
   * Load configuration from file or environment variable
   */
  static load(configPath?: string): Config {
    const path = configPath || process.env.GRANOLA_CONFIG || this.DEFAULT_CONFIG_PATH;

    if (!existsSync(path)) {
      throw new Error(
        `Configuration file not found: ${path}\n` +
          `Run 'granola-webhook init' to create a default configuration.`
      );
    }

    try {
      const fileContent = readFileSync(path, 'utf-8');
      const rawConfig = JSON.parse(fileContent);

      // Validate with Zod
      const config = ConfigSchema.parse(rawConfig);

      // Set defaults
      if (!config.cache_file) {
        config.cache_file = this.DEFAULT_CACHE_PATH;
      }
      if (!config.state_db) {
        config.state_db = this.DEFAULT_STATE_DB_PATH;
      }

      return config as Config;
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errors = error.errors.map((e) => `  - ${e.path.join('.')}: ${e.message}`).join('\n');
        throw new Error(`Configuration validation failed:\n${errors}`);
      }
      throw error;
    }
  }

  /**
   * Create a default configuration file
   */
  static createDefault(configPath?: string): string {
    const path = configPath || this.DEFAULT_CONFIG_PATH;

    // Create directory if it doesn't exist
    mkdirSync(dirname(path), { recursive: true });

    const defaultConfig: Config = {
      cache_file: this.DEFAULT_CACHE_PATH,
      webhooks: [
        {
          name: 'primary',
          url: '${GRANOLA_WEBHOOK_URL}',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ${GRANOLA_WEBHOOK_TOKEN}',
          },
          enabled: true,
          timeout: 30000,
        },
      ],
      filters: {
        valid_meetings_only: false,
        min_age_seconds: 30,
      },
      payload: {
        format: 'full',
      },
      retry: {
        max_attempts: 5,
        initial_delay: 60,
        max_delay: 3600,
        backoff_multiplier: 2,
        retry_status_codes: [429, 500, 502, 503, 504],
      },
      state_db: this.DEFAULT_STATE_DB_PATH,
      logging: {
        level: 'INFO',
        file: join(homedir(), '.local/share/granola-webhook/daemon.log'),
        max_size_mb: 10,
        backup_count: 3,
      },
      debounce_seconds: 5,
      max_concurrent_webhooks: 3,
    };

    writeFileSync(path, JSON.stringify(defaultConfig, null, 2), 'utf-8');
    return path;
  }

  /**
   * Get default configuration path
   */
  static getDefaultConfigPath(): string {
    return this.DEFAULT_CONFIG_PATH;
  }
}
