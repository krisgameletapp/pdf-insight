import type { HistoryEntry } from '../lib/history';
import { TYPE_LABELS } from '../lib/format';

interface Props {
  entries: HistoryEntry[];
  onOpen: (entry: HistoryEntry) => void;
  onClear: () => void;
}

const dateTime = new Intl.DateTimeFormat('pl-PL', { dateStyle: 'short', timeStyle: 'short' });

export function HistoryList({ entries, onOpen, onClear }: Props) {
  return (
    <aside className="history" aria-labelledby="history-title">
      <div className="history__head">
        <h2 id="history-title" className="history__title">
          Ostatnie analizy
        </h2>
        {entries.length > 0 && (
          <button type="button" className="btn btn--small btn--ghost" onClick={onClear}>
            Wyczyść
          </button>
        )}
      </div>
      {entries.length === 0 ? (
        <p className="muted history__empty">
          Nie masz jeszcze żadnych analiz. Wyniki zapiszą się tutaj, tylko w tej przeglądarce.
        </p>
      ) : (
        <ul className="history__list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <button type="button" className="history__item" onClick={() => onOpen(entry)}>
                <span className="history__name">
                  {entry.result.document.title ?? entry.result.document.fileName}
                </span>
                <span className="history__sub">
                  {TYPE_LABELS[entry.result.document.type]} ·{' '}
                  {dateTime.format(new Date(entry.savedAt))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
