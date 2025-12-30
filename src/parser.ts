/**
 * Parser for Granola's double-encoded cache-v3.json file
 */

import { readFileSync } from 'fs';
import type {
  GranolaCache,
  GranolaCacheInner,
  GranolaDocument,
  ParsedCacheData,
} from './types';

export class GranolaCacheParser {
  constructor(private cachePath: string) {}

  /**
   * Parse the double-encoded cache file
   * Returns structured data with documents and transcripts
   */
  parse(): ParsedCacheData {
    try {
      // Read the file
      const fileContent = readFileSync(this.cachePath, 'utf-8');

      // First decode: parse outer JSON
      const outerData: GranolaCache = JSON.parse(fileContent);

      if (!outerData.cache) {
        throw new Error('Invalid cache format: missing "cache" key');
      }

      // Second decode: parse the inner JSON string
      const innerData: GranolaCacheInner = JSON.parse(outerData.cache);

      const state = innerData.state || {};

      return {
        documents: state.documents || {},
        transcripts: state.transcripts || {},
        version: innerData.version || 'unknown',
        parsed_at: new Date().toISOString(),
      };
    } catch (error) {
      if (error instanceof Error) {
        if (error.message.includes('ENOENT')) {
          throw new Error(`Cache file not found: ${this.cachePath}`);
        } else if (error instanceof SyntaxError) {
          throw new Error(`JSON parse error: ${error.message}`);
        }
      }
      throw error;
    }
  }

  /**
   * Get documents that haven't been seen before
   */
  getNewDocuments(seenIds: Set<string>): GranolaDocument[] {
    const data = this.parse();
    const documents = data.documents;

    const newDocs: GranolaDocument[] = [];

    for (const [docId, docData] of Object.entries(documents)) {
      if (!seenIds.has(docId)) {
        // Ensure ID is in the document
        docData.id = docId;
        newDocs.push(docData);
      }
    }

    return newDocs;
  }

  /**
   * Get a specific document by ID
   */
  getDocumentById(documentId: string): GranolaDocument | null {
    const data = this.parse();
    const doc = data.documents[documentId];
    if (doc) {
      doc.id = documentId;
      return doc;
    }
    return null;
  }

  /**
   * Get all document IDs in the cache
   */
  getAllDocumentIds(): string[] {
    const data = this.parse();
    return Object.keys(data.documents);
  }
}
