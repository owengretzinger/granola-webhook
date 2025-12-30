/**
 * CLI commands for granola-webhook daemon
 */

import { Command } from 'commander';
import { existsSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { ConfigManager } from './config';
import { GranolaDaemon } from './daemon';
import { spawn } from 'child_process';

const program = new Command();

program
  .name('granola-webhook')
  .description('Granola Webhook Daemon - Automatically send webhooks for Granola meeting notes')
  .version('0.1.0');

/**
 * Initialize configuration
 */
program
  .command('init')
  .description('Create a default configuration file')
  .option('-c, --config <path>', 'Configuration file path')
  .action((options) => {
    try {
      const configPath = ConfigManager.createDefault(options.config);
      console.log('✓ Created default configuration at:', configPath);
      console.log('\nNext steps:');
      console.log(`1. Edit the config file: ${configPath}`);
      console.log('2. Set environment variables:');
      console.log('   export GRANOLA_WEBHOOK_URL="https://your-webhook-url"');
      console.log('   export GRANOLA_WEBHOOK_TOKEN="your-token"');
      console.log('3. Test webhook: granola-webhook test-webhook');
      console.log('4. Start daemon: granola-webhook start');
    } catch (error) {
      console.error('Error creating configuration:', error);
      process.exit(1);
    }
  });

/**
 * Start daemon in foreground
 */
program
  .command('start')
  .description('Start the webhook daemon (foreground)')
  .option('-c, --config <path>', 'Configuration file path')
  .action(async (options) => {
    try {
      const config = ConfigManager.load(options.config);
      const daemon = new GranolaDaemon(config);

      // Handle graceful shutdown
      process.on('SIGINT', async () => {
        console.log('\nReceived SIGINT, shutting down...');
        await daemon.stop();
        process.exit(0);
      });

      process.on('SIGTERM', async () => {
        console.log('\nReceived SIGTERM, shutting down...');
        await daemon.stop();
        process.exit(0);
      });

      await daemon.start();
    } catch (error) {
      console.error('Error starting daemon:', error);
      process.exit(1);
    }
  });

/**
 * Show daemon status
 */
program
  .command('status')
  .description('Show daemon status and statistics')
  .option('-c, --config <path>', 'Configuration file path')
  .action((options) => {
    try {
      const config = ConfigManager.load(options.config);
      const daemon = new GranolaDaemon(config);
      const stats = daemon.getStats();

      console.log('Granola Webhook Daemon Status');
      console.log('==============================\n');
      console.log(`Documents seen: ${stats.documents_seen}`);
      console.log(`Webhooks pending: ${stats.webhooks_pending}`);
      console.log(`Webhooks sent (24h): ${stats.webhooks_success_24h}`);
      console.log(`Webhooks failed (24h): ${stats.webhooks_failed_24h}`);
    } catch (error) {
      console.error('Error getting status:', error);
      process.exit(1);
    }
  });

/**
 * View logs
 */
program
  .command('logs')
  .description('View daemon logs')
  .option('-f, --follow', 'Follow log output')
  .option('-n, --lines <number>', 'Number of lines to show', '50')
  .action((options) => {
    const logPath = join(homedir(), '.local/share/granola-webhook/daemon.log');

    if (!existsSync(logPath)) {
      console.log('No log file found at:', logPath);
      return;
    }

    if (options.follow) {
      // Follow logs with tail -f
      const tail = spawn('tail', ['-f', '-n', options.lines, logPath], {
        stdio: 'inherit',
      });

      process.on('SIGINT', () => {
        tail.kill();
        process.exit(0);
      });
    } else {
      // Show last N lines
      const tail = spawn('tail', ['-n', options.lines, logPath]);
      tail.stdout.pipe(process.stdout);
      tail.stderr.pipe(process.stderr);
    }
  });

/**
 * Test webhook delivery
 */
program
  .command('test-webhook')
  .description('Send a test webhook')
  .option('-c, --config <path>', 'Configuration file path')
  .action(async (options) => {
    try {
      const config = ConfigManager.load(options.config);

      console.log('Sending test webhook...\n');

      const testPayload = {
        event: 'granola.document.created' as const,
        timestamp: new Date().toISOString(),
        version: '1.0',
        data: {
          id: 'test-' + Date.now(),
          title: 'Test Meeting Note',
          type: 'meeting',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          valid_meeting: true,
          notes: { ops: [] },
        },
      };

      const { WebhookDelivery } = await import('./webhook');
      const delivery = new WebhookDelivery(config.retry);

      for (const webhookConfig of config.webhooks) {
        if (webhookConfig.enabled === false) {
          console.log(`⊘ Skipping disabled webhook: ${webhookConfig.name}`);
          continue;
        }

        console.log(`→ Testing webhook: ${webhookConfig.name}`);
        console.log(`  URL: ${webhookConfig.url}`);

        const result = await delivery.sendWebhook(webhookConfig, testPayload);

        if (result.success) {
          console.log(`  ✓ Success\n`);
        } else {
          console.log(`  ✗ Failed: ${result.error}\n`);
        }
      }
    } catch (error) {
      console.error('Error testing webhook:', error);
      process.exit(1);
    }
  });

/**
 * Show configuration
 */
program
  .command('config')
  .description('Show current configuration')
  .option('-c, --config <path>', 'Configuration file path')
  .action((options) => {
    try {
      const configPath = options.config || ConfigManager.getDefaultConfigPath();

      if (!existsSync(configPath)) {
        console.error('Configuration file not found:', configPath);
        console.log('\nRun "granola-webhook init" to create one.');
        process.exit(1);
      }

      const content = readFileSync(configPath, 'utf-8');
      console.log('Configuration file:', configPath);
      console.log('='.repeat(60));
      console.log(content);
    } catch (error) {
      console.error('Error reading configuration:', error);
      process.exit(1);
    }
  });

/**
 * Install launchd service (macOS)
 */
program
  .command('install-service')
  .description('Install launchd service (macOS only)')
  .action(() => {
    console.log('Install launchd service');
    console.log('This feature is coming soon!');
    console.log('\nFor now, you can run the daemon manually:');
    console.log('  granola-webhook start');
  });

export function runCLI(): void {
  program.parse(process.argv);
}
