import { AnalysisResultSchema, type AnalysisResult, type AnalyzeRequest } from '../lib/schema';

const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
// Worker worst case (chunked doc: map + merge, each with one retry) stays under this.
const CLIENT_TIMEOUT_MS = 120_000;

export class ApiError extends Error {
  /** False for errors a retry cannot fix (bad input, too long document). */
  readonly retryable: boolean;

  constructor(message: string, retryable = true) {
    super(message);
    this.name = 'ApiError';
    this.retryable = retryable;
  }
}

function readServerMessage(body: unknown): string | null {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const err = (body as { error: unknown }).error;
    if (typeof err === 'object' && err !== null && 'message' in err) {
      const msg = (err as { message: unknown }).message;
      if (typeof msg === 'string') return msg;
    }
  }
  return null;
}

/** Sends extracted text to the backend proxy and validates the answer before it reaches the UI. */
export async function analyzeDocument(
  payload: AnalyzeRequest,
  signal?: AbortSignal,
): Promise<AnalysisResult> {
  if (!API_URL) throw new ApiError('Brak konfiguracji adresu API (VITE_API_URL).');

  const timeout = AbortSignal.timeout(CLIENT_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  let res: Response;
  try {
    res = await fetch(`${API_URL}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: combined,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new ApiError('Serwer nie odpowiedział na czas. Spróbuj ponownie.');
    }
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError('Brak połączenia z serwerem analizy. Sprawdź internet i spróbuj ponownie.');
  }

  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const retryable = res.status >= 500 || res.status === 429;
    throw new ApiError(
      readServerMessage(body) ?? `Błąd serwera (${res.status}). Spróbuj ponownie.`,
      retryable,
    );
  }

  const parsed = AnalysisResultSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError('Otrzymano dane w nieprawidłowym formacie. Spróbuj ponownie.');
  }
  return parsed.data;
}
