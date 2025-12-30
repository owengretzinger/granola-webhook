#!/usr/bin/env bun
/**
 * Test script to verify that chokidar can detect changes to Granola's cache-v3.json
 *
 * Run this script and then create/edit a note in Granola to see if we receive events.
 * If we do, we can proceed with the full implementation using chokidar.
 * If not, we'll need to explore alternatives (polling, directory watching, etc.)
 */

import chokidar from 'chokidar';
import { existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const CACHE_FILE_PATH = join(
  homedir(),
  'Library/Application Support/Granola/cache-v3.json'
);

console.log('🔍 Granola File Watcher Test');
console.log('================================\n');
console.log(`Watching: ${CACHE_FILE_PATH}`);
console.log(`File exists: ${existsSync(CACHE_FILE_PATH)}\n`);

if (!existsSync(CACHE_FILE_PATH)) {
  console.error('❌ Cache file not found!');
  console.error('Make sure Granola is installed and has been run at least once.');
  process.exit(1);
}

console.log('👀 Starting file watcher...');
console.log('Now open Granola and create/edit a note to test if events are detected.\n');
console.log('Press Ctrl+C to stop.\n');

// Create watcher with options to handle various write patterns
const watcher = chokidar.watch(CACHE_FILE_PATH, {
  // Important options for detecting changes from Electron apps
  persistent: true,
  ignoreInitial: false,  // Log the initial add event
  usePolling: false,     // Use native FSEvents on macOS
  awaitWriteFinish: {
    stabilityThreshold: 500,  // Wait 500ms for file to stabilize
    pollInterval: 100
  },
  // Atomic writes might show up as unlinkDir + addDir
  atomic: true
});

let eventCount = 0;

watcher
  .on('add', (path) => {
    eventCount++;
    console.log(`[${new Date().toISOString()}] ✅ Event #${eventCount}: 'add' - ${path}`);
  })
  .on('change', (path) => {
    eventCount++;
    console.log(`[${new Date().toISOString()}] 🔄 Event #${eventCount}: 'change' - ${path}`);
    console.log('   ✓ File change detected! Chokidar works with Granola.\n');
  })
  .on('unlink', (path) => {
    eventCount++;
    console.log(`[${new Date().toISOString()}] 🗑️  Event #${eventCount}: 'unlink' - ${path}`);
    console.log('   (This might happen with atomic writes)\n');
  })
  .on('error', (error) => {
    console.error(`[${new Date().toISOString()}] ❌ Watcher error:`, error);
  })
  .on('ready', () => {
    console.log('✅ Watcher is ready and monitoring file changes.\n');
    console.log('Instructions:');
    console.log('1. Open Granola');
    console.log('2. Create a new note or edit an existing one');
    console.log('3. Save/finish the note');
    console.log('4. Watch for events in this terminal\n');
  });

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n\n📊 Summary:');
  console.log(`Total events detected: ${eventCount}`);
  console.log('\nClosing watcher...');
  watcher.close();
  process.exit(0);
});
