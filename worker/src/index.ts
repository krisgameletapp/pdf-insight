import { z } from 'zod';
import { mergeChunkResults, splitIntoChunks, uniqueStrings } from '../../src/lib/chunk';
import { groundAmounts, groundDate, groundDates } from '../../src/lib/grounding';
import {
  type PageImage,
  AiOutputSchema,
  AnalysisResultSchema,
  AnalyzeRequestSchema,
  buildResult,
  countSentences,
  type AiOutput,
} from '../../src/lib/schema';
import { activeModel, AiError, createConfig, generateValidated, type GeminiConfig } from './gemini';
import {
  AI_RESPONSE_SCHEMA,
  MERGE_INSTRUCTION,
  MERGE_RESPONSE_SCHEMA,
  OCR_INSTRUCTION,
  OCR_RESPONSE_SCHEMA,
  SYSTEM_INSTRUCTION,
  buildMergePrompt,
  buildUserPrompt,
  insertOcrText,
} from './prompt';

export interface Env {
  GEMINI_API_KEY: string;
  /** Comma-separated, in order of preference (fallback on overload/quota). */
  GEMINI_MODELS: string;
  ALLOWED_ORIGINS: string;
  RATE_LIMITER: RateLimit;
  GLOBAL_LIMITER: RateLimit;
}

/** Limits — keep in sync with README. */
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_CHARS = 400_000;
const CHUNK_CHARS = 60_000;
const MAX_CHUNKS = Math.ceil(MAX_TEXT_CHARS / CHUNK_CHARS);

/** Summary must have 3–5 sentences; the counter is heuristic (abbreviations), so allow slack upward. */
const summaryRule = (s: string) => {
  const n = countSentences(s);
  return n >= 3 && n <= 7;
};
const SUMMARY_MSG = 'summary must have 3-5 sentences';

const SingleOutputSchema = AiOutputSchema.refine((o) => summaryRule(o.summary), {
  message: SUMMARY_MSG,
  path: ['summary'],
});

/** Partial extraction from one chunk: narrative fields are rewritten later. */
const ChunkOutputSchema = AiOutputSchema.extend({
  keyPoints: AiOutputSchema.shape.keyPoints.min(1),
});

const MergeOutputSchema = z.object({
  summary: z.string().trim().min(1).refine(summaryRule, SUMMARY_MSG),
  keyPoints: AiOutputSchema.shape.keyPoints,
});

/** Reads the body as UTF-8, aborting once it exceeds `limit` bytes (works without Content-Length). */
async function readBodyLimited(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const p of parts) {
    all.set(p, offset);
    offset += p.byteLength;
  }
  return new TextDecoder().decode(all);
}

function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  const allowed = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
  const headers: Record<string, string> = { Vary: 'Origin' };
  if (origin && allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}

/** Error messages are user-facing and therefore in Polish. */
function fail(status: number, code: string, message: string, headers: Record<string, string>) {
  return json({ error: { code, message } }, status, headers);
}

const OcrOutputSchema = z.object({
  pages: z.array(z.object({ page: z.number().int().positive(), text: z.string() })),
});

/**
 * Step 1 (only for scans): transcribe page images to text, so that analysis and
 * grounding always work on plain text — data read from scans is verifiable too.
 */
async function transcribeScans(
  text: string,
  images: readonly PageImage[],
  config: GeminiConfig,
): Promise<string> {
  if (images.length === 0) return text;
  const { pages } = await generateValidated(
    config,
    OCR_INSTRUCTION,
    `Transcribe pages: ${images.map((i) => i.page).join(', ')}.`,
    OCR_RESPONSE_SCHEMA,
    OcrOutputSchema,
    images,
  );
  const wanted = new Set(images.map((i) => i.page));
  return insertOcrText(
    text,
    pages.filter((p) => wanted.has(p.page) && p.text.trim()),
  );
}

async function analyze(
  text: string,
  config: GeminiConfig,
): Promise<{ ai: AiOutput; chunks: number }> {
  const chunks = splitIntoChunks(text, CHUNK_CHARS);

  if (chunks.length === 1) {
    const ai = await generateValidated(
      config,
      SYSTEM_INSTRUCTION,
      buildUserPrompt(chunks[0]),
      AI_RESPONSE_SCHEMA,
      SingleOutputSchema,
    );
    return { ai, chunks: 1 };
  }

  // Map: extract each fragment in parallel. Reduce: merge lists deterministically,
  // then ask the model once for a whole-document summary and key points.
  const parts = await Promise.all(
    chunks.map((chunk, i) =>
      generateValidated(
        config,
        SYSTEM_INSTRUCTION,
        buildUserPrompt(chunk, { index: i + 1, total: chunks.length }),
        AI_RESPONSE_SCHEMA,
        ChunkOutputSchema,
      ),
    ),
  );
  const merged = mergeChunkResults(parts);
  const narrative = await generateValidated(
    config,
    MERGE_INSTRUCTION.replaceAll('{LANG}', merged.language),
    buildMergePrompt(parts),
    MERGE_RESPONSE_SCHEMA,
    MergeOutputSchema,
  );
  return { ai: { ...merged, ...narrative }, chunks: chunks.length };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(origin, env);
    const url = new URL(request.url);

    if (url.pathname === '/health' && request.method === 'GET') {
      return json({ ok: true }, 200, cors);
    }
    if (url.pathname !== '/analyze') return fail(404, 'not_found', 'Nie znaleziono.', cors);

    // CORS: only the demo domain (and localhost in dev) may call the API from a browser.
    if (!cors['Access-Control-Allow-Origin']) {
      return fail(403, 'forbidden_origin', 'Niedozwolone źródło żądania.', cors);
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST')
      return fail(405, 'method', 'Dozwolona jest tylko metoda POST.', cors);

    // CORS stops browsers only — scripts can fake Origin, so limit per IP and globally
    // to protect the free Gemini quota that keeps the demo alive.
    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    const [perIp, global] = await Promise.all([
      env.RATE_LIMITER.limit({ key: ip }),
      env.GLOBAL_LIMITER.limit({ key: 'global' }),
    ]);
    if (!perIp.success || !global.success) {
      return fail(
        429,
        'rate_limited',
        'Zbyt wiele analiz w krótkim czasie. Spróbuj ponownie za minutę.',
        cors,
      );
    }

    const declared = Number(request.headers.get('Content-Length') ?? '0');
    if (declared > MAX_BODY_BYTES) {
      return fail(413, 'too_large', 'Dokument jest zbyt duży do analizy.', cors);
    }
    const raw = await readBodyLimited(request, MAX_BODY_BYTES);
    if (raw === null) {
      return fail(413, 'too_large', 'Dokument jest zbyt duży do analizy.', cors);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_json', 'Nieprawidłowe żądanie.', cors);
    }
    const parsed = AnalyzeRequestSchema.safeParse(body);
    if (!parsed.success) return fail(400, 'bad_request', 'Nieprawidłowe dane żądania.', cors);

    const { fileName, pages, text, images, skippedPages } = parsed.data;
    if (text.length > MAX_TEXT_CHARS) {
      return fail(
        413,
        'text_too_long',
        `Dokument zawiera zbyt dużo tekstu (limit ok. ${Math.round(MAX_TEXT_CHARS / 1000)} tys. znaków, ${MAX_CHUNKS} fragmentów).`,
        cors,
      );
    }
    if (!env.GEMINI_API_KEY) {
      return fail(500, 'config', 'Serwer nie jest skonfigurowany.', cors);
    }

    const config: GeminiConfig = createConfig(env.GEMINI_API_KEY, env.GEMINI_MODELS);
    try {
      const fullText = await transcribeScans(text, images, config);
      const { ai: rawAi, chunks } = await analyze(fullText, config);
      // Anti-hallucination: drop amounts and dates that are not written in the source
      // (text layer + OCR transcription of scans).
      const ai = {
        ...rawAi,
        date: groundDate(rawAi.date, fullText),
        amounts: groundAmounts(rawAi.amounts, fullText).kept,
        dates: groundDates(rawAi.dates, fullText).kept,
        keywords: uniqueStrings(rawAi.keywords),
        entities: {
          organizations: uniqueStrings(rawAi.entities.organizations),
          people: uniqueStrings(rawAi.entities.people),
        },
      };
      const result = buildResult({ fileName, pages }, ai, {
        model: activeModel(config),
        chunks,
        analyzedAt: new Date().toISOString(),
        ...(images.length ? { ocrPages: images.map((i) => i.page) } : {}),
        ...(skippedPages.length ? { skippedPages } : {}),
      });
      // Final gate: never return anything that does not match the public schema.
      const checked = AnalysisResultSchema.safeParse(result);
      if (!checked.success) {
        return fail(502, 'invalid_ai', 'AI zwróciło niepoprawne dane. Spróbuj ponownie.', cors);
      }
      return json(checked.data, 200, cors);
    } catch (err) {
      if (err instanceof AiError) {
        const map = {
          quota: [503, 'Limit zapytań do AI został chwilowo wyczerpany. Spróbuj za chwilę.'],
          timeout: [504, 'Analiza trwała zbyt długo. Spróbuj ponownie.'],
          invalid: [502, 'AI zwróciło niepoprawne dane mimo ponownej próby. Spróbuj ponownie.'],
          upstream: [502, 'Usługa AI jest chwilowo niedostępna. Spróbuj ponownie.'],
        } as const;
        const [status, message] = map[err.kind];
        return fail(status, `ai_${err.kind}`, message, cors);
      }
      return fail(500, 'internal', 'Wystąpił nieoczekiwany błąd serwera.', cors);
    }
  },
} satisfies ExportedHandler<Env>;
