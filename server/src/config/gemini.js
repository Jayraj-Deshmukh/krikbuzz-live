import { GoogleGenAI } from '@google/genai';
import { env } from './env.js';

let client = null;

export function isGeminiConfigured(apiKey = env.GEMINI_API_KEY) {
  return Boolean(apiKey && apiKey.trim().length > 0);
}

export function getGeminiClient() {
  if (!isGeminiConfigured()) return null;
  if (!client) {
    client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return client;
}

export async function generateGeminiText({
  prompt,
  systemInstruction,
  temperature = 0.4,
  maxOutputTokens = 250,
  timeoutMs = env.GEMINI_TIMEOUT_MS,
  model = env.GEMINI_MODEL,
  aiClient = getGeminiClient(),
}) {
  if (!aiClient) {
    return null;
  }

  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Gemini request timed out after ${timeoutMs}ms`);
      err.code = 'GEMINI_TIMEOUT';
      reject(err);
    }, timeoutMs);
  });

  try {
    const requestPromise = aiClient.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction,
        temperature,
        maxOutputTokens,
      },
    });

    const response = await Promise.race([requestPromise, timeoutPromise]);
    const text = typeof response?.text === 'string' ? response.text.trim() : '';
    return text || null;
  } finally {
    clearTimeout(timer);
  }
}
