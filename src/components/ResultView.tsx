import { useEffect, useRef, useState } from 'react';
import { jsonFileName } from '../lib/file';
import { downloadJson, formatAmount, formatDate, formatLanguage, TYPE_LABELS } from '../lib/format';
import { splitDates, type AnalysisResult, type DateEntry } from '../lib/schema';
import { JsonPreview } from './JsonPreview';

interface Props {
  result: AnalysisResult;
  onNew: () => void;
}

type Tab = 'view' | 'json';

export function ResultView({ result, onNew }: Props) {
  const [tab, setTab] = useState<Tab>('view');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { document: doc } = result;
  const { key: keyDates, reference: referenceDates } = splitDates(result.dates);

  useEffect(() => {
    headingRef.current?.focus();
  }, [result]);

  return (
    <section className="result" aria-labelledby="result-title">
      <header className="result__header panel">
        <div className="result__meta">
          <span className="badge">{TYPE_LABELS[doc.type]}</span>
          <span>{doc.fileName}</span>
          <span>
            {doc.pages} {doc.pages === 1 ? 'strona' : 'str.'}
          </span>
          <span>{formatLanguage(doc.language)}</span>
          {doc.date && <span>{formatDate(doc.date)}</span>}
        </div>
        <h2 id="result-title" ref={headingRef} tabIndex={-1} className="result__title">
          {doc.title ?? 'Dokument bez tytułu'}
        </h2>
        <div className="actions">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => downloadJson(result, jsonFileName(doc.fileName))}
          >
            Pobierz JSON
          </button>
          <button type="button" className="btn btn--ghost" onClick={onNew}>
            Analizuj inny plik
          </button>
        </div>
      </header>

      {result.meta?.ocrPages?.length ? (
        <p className="notice" role="note">
          Strony bez warstwy tekstowej ({result.meta.ocrPages.join(', ')}) zostały odczytane ze
          skanu przez AI (OCR). Zweryfikuj dane pochodzące z tych stron.
        </p>
      ) : null}
      {result.meta?.skippedPages?.length ? (
        <p className="notice notice--warn" role="note">
          Pominięto skany stron {result.meta.skippedPages.join(', ')} (przekroczony limit stron
          OCR). Ich treść nie została uwzględniona w analizie.
        </p>
      ) : null}

      <div className="tabs" role="tablist" aria-label="Widok wyniku">
        {(['view', 'json'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${t}`}
            aria-selected={tab === t}
            aria-controls={`panel-${t}`}
            tabIndex={tab === t ? 0 : -1}
            className="tabs__tab"
            onClick={() => setTab(t)}
            onKeyDown={(e) => {
              const keyMap: Record<string, Tab> = {
                ArrowRight: t === 'view' ? 'json' : 'view',
                ArrowLeft: t === 'view' ? 'json' : 'view',
                Home: 'view',
                End: 'json',
              };
              const next = keyMap[e.key];
              if (next) {
                e.preventDefault();
                setTab(next);
                document.getElementById(`tab-${next}`)?.focus();
              }
            }}
          >
            {t === 'view' ? 'Podsumowanie i dane' : 'Podgląd JSON'}
          </button>
        ))}
      </div>

      {tab === 'view' ? (
        <div
          id="panel-view"
          role="tabpanel"
          aria-labelledby="tab-view"
          className="grid"
          tabIndex={0}
        >
          <Card title="Podsumowanie" wide>
            <p className="summary">{result.summary}</p>
          </Card>

          <Card title="Najważniejsze punkty" wide>
            <ul className="list">
              {result.keyPoints.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </Card>

          <Card title="Kluczowe daty">
            <DateList dates={keyDates} empty="Brak terminów i kluczowych dat" />
          </Card>

          <Card title="Inne daty (odwołania)">
            <DateList dates={referenceDates} empty="Brak innych dat" />
          </Card>

          <Card title="Kwoty" wide>
            {result.amounts.length ? (
              <dl className="pairs">
                {result.amounts.map((a, i) => (
                  <div key={i} className="pairs__row">
                    <dt>{a.context}</dt>
                    <dd className="num">{formatAmount(a.value, a.currency)}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <Empty>Brak kwot w dokumencie</Empty>
            )}
          </Card>

          <Card title="Organizacje">
            <Chips items={result.entities.organizations} empty="Brak organizacji" />
          </Card>

          <Card title="Osoby">
            <Chips items={result.entities.people} empty="Brak osób" />
          </Card>

          <Card title="Słowa kluczowe" wide>
            <Chips items={result.keywords} empty="Brak słów kluczowych" />
          </Card>
        </div>
      ) : (
        <div id="panel-json" role="tabpanel" aria-labelledby="tab-json">
          <JsonPreview data={result} />
        </div>
      )}
    </section>
  );
}

function Card({
  title,
  wide,
  children,
}: {
  title: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <article className={`panel card${wide ? ' card--wide' : ''}`}>
      <h3 className="card__title">{title}</h3>
      {children}
    </article>
  );
}

function DateList({ dates, empty }: { dates: DateEntry[]; empty: string }) {
  if (!dates.length) return <Empty>{empty}</Empty>;
  return (
    <dl className="pairs">
      {dates.map((d, i) => (
        <div key={i} className="pairs__row">
          <dt>{d.context}</dt>
          <dd className="num">
            <time dateTime={d.date}>{formatDate(d.date)}</time>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Chips({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="chips">
      {items.map((item, i) => (
        <li key={`${i}-${item}`} className="chip">
          {item}
        </li>
      ))}
    </ul>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="muted">{children}</p>;
}
