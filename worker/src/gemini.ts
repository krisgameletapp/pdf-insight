import type { z } from 'zod';
import type { PageImage } from '../../src/lib/schema';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const REQUEST_TIMEOUT_MS = 25_000;
const SECOND_PASS_DELAY_MS = 1_500;
/** Do not start a second pass through the model chain later than this into the request. */
const SECOND_PASS_DEADLINE_MS = 8_000;

export class AiError extends Error {
  constructor(
    message: string,
    readonly kind: 'upstream' | 'invalid' | 'quota' | 'timeout',
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export interface GeminiConfig {
  apiKey: string;
  /** Models in order of preference; the next one is used when one is overloaded or out of quota. */
  models: readonly string[];
  /** Index of the model that last answered — later calls in the same request start there. */
  active: number;
  /** Request start time, used to bound fallback retries. */
  startedAt: number;
}

export function createConfig(apiKey: string, modelList: string): GeminiConfig {
  const models = modelList
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  if (models.length === 0) throw new Error('GEMINI_MODELS is empty');
  return { apiKey, models, active: 0, startedAt: Date.now() };
}

/** Name of the model that produced the result (for meta.model). */
export function activeModel(config: GeminiConfig): string {
  return config.models[config.active];
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

async function callGemini(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userText: string,
  responseSchema: object,
  images: readonly PageImage[],
): Promise<unknown> {
  // Scanned pages go as inline images right after the text, labelled with their page number.
  const imageParts = images.flatMap((img) => [
    { text: `[Obraz strony ${img.page}]` },
    { inline_data: { mime_type: 'image/jpeg', data: img.data } },
  ]);
  const body = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: userText }, ...imageParts] }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema,
    },
  };

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    throw new AiError(
      isTimeout ? 'AI timeout' : 'AI network error',
      isTimeout ? 'timeout' : 'upstream',
    );
  }

  if (res.status === 429) throw new AiError('AI quota exceeded', 'quota');
  if (!res.ok) {
    // Server-side log for diagnosis (Cloudflare observability). Gemini error bodies
    // contain status/reason only — never the API key or the document text.
    const detail = (await res.text().catch(() => '')).slice(0, 500);
    console.error(JSON.stringify({ event: 'gemini_error', model, status: res.status, detail }));
    throw new AiError(`AI HTTP ${res.status}`, 'upstream');
  }

  let data: GeminiResponse;
  try {
    data = await res.json();
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    throw new AiError('Unreadable AI response', isTimeout ? 'timeout' : 'invalid');
  }
  if (data.promptFeedback?.blockReason) throw new AiError('AI blocked the prompt', 'invalid');
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text) throw new AiError('Empty AI response', 'invalid');

  try {
    return JSON.parse(text);
  } catch {
    throw new AiError('AI returned non-JSON', 'invalid');
  }
}

/**
 * Tries the active model, falling back to the next ones on overload (5xx), quota (429)
 * or an unknown model (404). Invalid answers and timeouts are not retried here.
 */
async function callWithFallback(
  config: GeminiConfig,
  systemInstruction: string,
  userText: string,
  responseSchema: object,
  images: readonly PageImage[],
): Promise<unknown> {
  let lastError: unknown;
  // Overload spikes on Google's side are short: if every model answers 503/429,
  // wait briefly and walk the chain once more (only while there is time left).
  for (let pass = 0; pass < 2; pass++) {
    if (pass > 0) {
      if (Date.now() - config.startedAt > SECOND_PASS_DEADLINE_MS) break;
      await new Promise((r) => setTimeout(r, SECOND_PASS_DELAY_MS));
    }
    for (let i = pass === 0 ? config.active : 0; i < config.models.length; i++) {
      try {
        const raw = await callGemini(
          config.apiKey,
          config.models[i],
          systemInstruction,
          userText,
          responseSchema,
          images,
        );
        config.active = i;
        return raw;
      } catch (err) {
        const switchable =
          err instanceof AiError && (err.kind === 'quota' || err.kind === 'upstream');
        if (!switchable) throw err;
        lastError = err;
      }
    }
  }
  throw lastError;
}

/**
 * Calls the model and validates the answer with Zod.
 * Brief rule: one retry on an invalid answer, then an error.
 */
export async function generateValidated<T>(
  config: GeminiConfig,
  systemInstruction: string,
  userText: string,
  responseSchema: object,
  validator: z.ZodType<T>,
  images: readonly PageImage[] = [],
): Promise<T> {
  let lastIssue = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const prompt =
      attempt === 1
        ? userText
        : `${userText}\n\nYour previous answer failed validation: ${lastIssue}. Return corrected JSON that follows all rules.`;
    try {
      const raw = await callWithFallback(config, systemInstruction, prompt, responseSchema, images);
      const parsed = validator.safeParse(raw);
      if (parsed.success) return parsed.data;
      lastIssue = parsed.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('; ');
    } catch (err) {
      if (err instanceof AiError && err.kind !== 'invalid') throw err;
      lastIssue = err instanceof Error ? err.message : 'unknown';
    }
  }
  throw new AiError(`Invalid AI output after retry: ${lastIssue}`, 'invalid');
}
