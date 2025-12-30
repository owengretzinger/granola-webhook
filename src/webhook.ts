/**
 * Webhook delivery with retry logic and exponential backoff
 */

import axios, { AxiosError } from 'axios';
import type { WebhookConfig, WebhookPayload, RetryConfig } from './types';

export class WebhookDelivery {
  private retryConfig: Required<RetryConfig>;

  constructor(retryConfig?: RetryConfig) {
    // Default retry configuration
    this.retryConfig = {
      max_attempts: retryConfig?.max_attempts ?? 5,
      initial_delay: retryConfig?.initial_delay ?? 60,
      max_delay: retryConfig?.max_delay ?? 3600,
      backoff_multiplier: retryConfig?.backoff_multiplier ?? 2,
      retry_status_codes: retryConfig?.retry_status_codes ?? [429, 500, 502, 503, 504],
    };
  }

  /**
   * Send a webhook with configured timeout and headers
   * Returns true if successful, false if should retry, throws on permanent failure
   */
  async sendWebhook(
    webhookConfig: WebhookConfig,
    payload: WebhookPayload
  ): Promise<{ success: boolean; shouldRetry: boolean; error?: string }> {
    const url = this.substituteEnvVars(webhookConfig.url);
    const timeout = webhookConfig.timeout ?? 30000; // 30s default
    const headers = this.substituteEnvVarsInHeaders(webhookConfig.headers ?? {});

    try {
      const response = await axios.post(url, payload, {
        headers,
        timeout,
        validateStatus: () => true, // Don't throw on any status code
      });

      // Success (2xx)
      if (response.status >= 200 && response.status < 300) {
        console.log(`[Webhook] ✓ Delivered successfully to ${url}`);
        return { success: true, shouldRetry: false };
      }

      // Retryable error (429, 5xx)
      if (this.retryConfig.retry_status_codes.includes(response.status)) {
        console.warn(
          `[Webhook] ⚠ Retryable error ${response.status} from ${url}`
        );
        return {
          success: false,
          shouldRetry: true,
          error: `HTTP ${response.status}: ${response.statusText}`,
        };
      }

      // Permanent error (4xx except 429)
      console.error(
        `[Webhook] ✗ Permanent error ${response.status} from ${url}`
      );
      return {
        success: false,
        shouldRetry: false,
        error: `HTTP ${response.status}: ${response.statusText}`,
      };
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const axiosError = error as AxiosError;

        // Timeout or network error - retryable
        if (axiosError.code === 'ECONNABORTED' || axiosError.code === 'ETIMEDOUT') {
          console.warn(`[Webhook] ⚠ Timeout for ${url}`);
          return {
            success: false,
            shouldRetry: true,
            error: 'Timeout',
          };
        }

        // Network error - retryable
        if (axiosError.code === 'ENOTFOUND' || axiosError.code === 'ECONNREFUSED') {
          console.warn(`[Webhook] ⚠ Network error for ${url}: ${axiosError.code}`);
          return {
            success: false,
            shouldRetry: true,
            error: `Network error: ${axiosError.code}`,
          };
        }
      }

      // Unknown error - don't retry to avoid infinite loops
      console.error(`[Webhook] ✗ Unexpected error for ${url}:`, error);
      return {
        success: false,
        shouldRetry: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Calculate exponential backoff delay for retry
   */
  calculateRetryDelay(attempt: number): number {
    const delay = this.retryConfig.initial_delay * Math.pow(this.retryConfig.backoff_multiplier, attempt);
    return Math.min(delay, this.retryConfig.max_delay);
  }

  /**
   * Check if should retry based on attempt count
   */
  shouldRetry(attempts: number): boolean {
    return attempts < this.retryConfig.max_attempts;
  }

  /**
   * Substitute environment variables in URL
   * Replaces ${VAR_NAME} with process.env.VAR_NAME
   */
  private substituteEnvVars(url: string): string {
    return url.replace(/\$\{([^}]+)\}/g, (match, varName) => {
      const value = process.env[varName];
      if (value === undefined) {
        console.warn(`[Webhook] Warning: Environment variable ${varName} not set`);
        return match; // Keep placeholder if not found
      }
      return value;
    });
  }

  /**
   * Substitute environment variables in headers
   */
  private substituteEnvVarsInHeaders(headers: Record<string, string>): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(headers)) {
      result[key] = this.substituteEnvVars(value);
    }
    return result;
  }
}
