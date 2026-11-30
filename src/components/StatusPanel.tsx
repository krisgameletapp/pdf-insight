import { useEffect, useState } from 'react';

interface LoadingProps {
  step: 'reading' | 'analyzing';
  fileName: string;
  pages?: number;
  startedAt?: number;
  onCancel: () => void;
}

const STEPS = [
  { key: 'reading', label: 'Odczyt tekstu z PDF' },
  { key: 'analyzing', label: 'Analiza AI: podsumowanie i dane' },
] as const;

export function LoadingPanel({ step, fileName, pages, startedAt, onCancel }: LoadingProps) {
  const elapsed = useElapsed(startedAt);
  const activeIndex = STEPS.findIndex((s) => s.key === step);

  return (
    <section className="panel status" aria-busy="true">
      <div className="spinner" aria-hidden="true" />
      <h2 className="status__title">Analizuję dokument…</h2>
      <p className="status__file">
        {fileName}
        {pages ? ` · ${pages} ${pages === 1 ? 'strona' : 'str.'}` : ''}
      </p>
      <p className="visually-hidden" aria-live="polite">
        {STEPS[activeIndex]?.label}
      </p>
      <ol className="steps">
        {STEPS.map((s, i) => (
          <li
            key={s.key}
            className={
              i < activeIndex ? 'steps__item--done' : i === activeIndex ? 'steps__item--active' : ''
            }
            aria-current={i === activeIndex ? 'step' : undefined}
          >
            {s.label}
            {i === activeIndex && step === 'analyzing' && elapsed > 0 ? (
              <span aria-hidden="true"> ({elapsed} s)</span>
            ) : null}
          </li>
        ))}
      </ol>
      <button type="button" className="btn btn--ghost" onClick={onCancel}>
        Anuluj
      </button>
    </section>
  );
}

function useElapsed(startedAt?: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  return startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
}

interface ErrorProps {
  message: string;
  canRetry: boolean;
  onRetry: () => void;
  onReset: () => void;
}

export function ErrorPanel({ message, canRetry, onRetry, onReset }: ErrorProps) {
  return (
    <section className="panel status status--error" role="alert">
      <svg className="status__icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 7v6M12 16.5v.5" />
      </svg>
      <h2 className="status__title">Nie udało się przeanalizować dokumentu</h2>
      <p className="status__message">{message}</p>
      <div className="actions">
        {canRetry && (
          <button type="button" className="btn btn--primary" onClick={onRetry} autoFocus>
            Spróbuj ponownie
          </button>
        )}
        <button
          type="button"
          className={canRetry ? 'btn btn--ghost' : 'btn btn--primary'}
          onClick={onReset}
          autoFocus={!canRetry}
        >
          Wybierz inny plik
        </button>
      </div>
    </section>
  );
}
