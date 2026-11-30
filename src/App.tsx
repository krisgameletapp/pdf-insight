import { useCallback, useState } from 'react';
import { HistoryList } from './components/HistoryList';
import { ResultView } from './components/ResultView';
import { ErrorPanel, LoadingPanel } from './components/StatusPanel';
import { UploadZone } from './components/UploadZone';
import { addToHistory, clearHistory, loadHistory, type HistoryEntry } from './lib/history';
import type { AnalysisResult } from './lib/schema';
import { useAnalysis } from './lib/useAnalysis';

export default function App() {
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());

  // Side effect (localStorage write) stays outside the state updater (StrictMode-safe).
  const onResult = useCallback((result: AnalysisResult) => {
    setHistory(addToHistory(result, loadHistory()));
  }, []);

  const { phase, start, retry, reset, show } = useAnalysis(onResult);
  // After "Anuluj" / "Analizuj inny plik" focus returns to the file picker instead of <body>.
  const [returned, setReturned] = useState(false);
  const backToUpload = useCallback(() => {
    setReturned(true);
    reset();
  }, [reset]);

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Przejdź do treści
      </a>
      <header className="topbar">
        <div className="container topbar__inner">
          <p className="logo">
            <span className="logo__mark" aria-hidden="true" />
            PDF&nbsp;Insight
          </p>
          <p className="topbar__tag">Podsumowanie i dane z PDF w kilka sekund</p>
        </div>
      </header>

      <main id="main" className="container layout">
        <div className="layout__main">
          {phase.status === 'idle' && (
            <>
              <h1 className="hero">
                Wgraj PDF. <span className="accent">Dostaniesz streszczenie i dane JSON.</span>
              </h1>
              <UploadZone onFile={start} autoFocus={returned} />
            </>
          )}
          {(phase.status === 'reading' || phase.status === 'analyzing') && (
            <LoadingPanel
              step={phase.status}
              fileName={phase.fileName}
              pages={phase.status === 'analyzing' ? phase.pages : undefined}
              startedAt={phase.status === 'analyzing' ? phase.startedAt : undefined}
              onCancel={backToUpload}
            />
          )}
          {phase.status === 'error' && (
            <ErrorPanel
              message={phase.message}
              canRetry={phase.canRetry}
              onRetry={retry}
              onReset={backToUpload}
            />
          )}
          {phase.status === 'done' && <ResultView result={phase.result} onNew={backToUpload} />}
        </div>

        <HistoryList
          entries={history}
          onOpen={(entry) => show(entry.result)}
          onClear={() => {
            clearHistory();
            setHistory([]);
          }}
        />
      </main>

      <footer className="footer container">
        <p className="muted">
          Wyniki generuje model AI i mogą zawierać błędy. Zweryfikuj kluczowe informacje w
          dokumencie źródłowym.
        </p>
      </footer>
    </div>
  );
}
