import { GoogleGenAI } from '@google/genai';
import { config } from '../config.js';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

/**
 * Returns a shared GoogleGenAI client for the current GEMINI_API_KEY.
 * Re-creates lazily if the key changes (useful in tests).
 */
export function getGeminiClient(): GoogleGenAI {
  const apiKey = config.geminiApiKey;
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}
