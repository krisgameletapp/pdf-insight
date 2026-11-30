import { beforeEach, describe, expect, it } from 'vitest';
import { addToHistory, clearHistory, HISTORY_LIMIT, loadHistory } from './history';
import type { AnalysisResult } from './schema';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

const result = (fileName: string): AnalysisResult => ({
  document: { fileName, pages: 1, language: 'pl', type: 'inne', title: null, date: null },
  summary: 'Jedno. Dwa. Trzy.',
  keyPoints: ['a', 'b', 'c'],
  entities: { organizations: [], people: [] },
  amounts: [],
  dates: [],
  keywords: [],
});

describe('history', () => {
  let storage: MemoryStorage;
  beforeEach(() => {
    storage = new MemoryStorage();
  });

  it('starts empty', () => {
    expect(loadHistory(storage)).toEqual([]);
  });

  it('stores newest first and caps the list', () => {
    let list = loadHistory(storage);
    for (let i = 0; i < HISTORY_LIMIT + 3; i++)
      list = addToHistory(result(`${i}.pdf`), list, storage);
    const loaded = loadHistory(storage);
    expect(loaded).toHaveLength(HISTORY_LIMIT);
    expect(loaded[0].result.document.fileName).toBe(`${HISTORY_LIMIT + 2}.pdf`);
  });

  it('drops corrupted entries instead of crashing', () => {
    storage.setItem('pdf-insight:history:v1', JSON.stringify([{ id: 'x' }, 'junk']));
    expect(loadHistory(storage)).toEqual([]);
    storage.setItem('pdf-insight:history:v1', '{not json');
    expect(loadHistory(storage)).toEqual([]);
  });

  it('clears', () => {
    addToHistory(result('a.pdf'), [], storage);
    clearHistory(storage);
    expect(loadHistory(storage)).toEqual([]);
  });
});
