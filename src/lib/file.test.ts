import { describe, expect, it } from 'vitest';
import { checkFileMeta, hasPdfSignature, jsonFileName, MAX_FILE_BYTES } from './file';

describe('checkFileMeta', () => {
  it('accepts a PDF under 10 MB', () => {
    expect(checkFileMeta({ name: 'a.pdf', type: 'application/pdf', size: 1000 })).toEqual({
      ok: true,
    });
  });

  it('accepts .pdf extension when the browser gives no MIME type', () => {
    expect(checkFileMeta({ name: 'A.PDF', type: '', size: 1000 }).ok).toBe(true);
  });

  it('rejects other file types', () => {
    expect(checkFileMeta({ name: 'a.docx', type: 'application/msword', size: 1000 }).ok).toBe(
      false,
    );
  });

  it('rejects files over 10 MB and empty files', () => {
    expect(
      checkFileMeta({ name: 'a.pdf', type: 'application/pdf', size: MAX_FILE_BYTES + 1 }).ok,
    ).toBe(false);
    expect(checkFileMeta({ name: 'a.pdf', type: 'application/pdf', size: 0 }).ok).toBe(false);
  });
});

describe('hasPdfSignature', () => {
  it('detects %PDF- header', () => {
    expect(hasPdfSignature(new TextEncoder().encode('%PDF-1.7\n...'))).toBe(true);
    expect(hasPdfSignature(new TextEncoder().encode('PK\u0003\u0004'))).toBe(false);
  });
});

describe('jsonFileName', () => {
  it('derives a safe JSON file name', () => {
    expect(jsonFileName('Umowa 14/2026.pdf')).toBe('Umowa_14_2026.insight.json');
    expect(jsonFileName('.pdf')).toBe('dokument.insight.json');
  });
});
