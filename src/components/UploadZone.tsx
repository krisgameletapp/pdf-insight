import { useId, useRef, useState, type DragEvent } from 'react';

interface Props {
  onFile: (file: File) => void;
  autoFocus?: boolean;
}

export function UploadZone({ onFile, autoFocus = false }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) onFile(file);
  };

  return (
    <section className="upload" aria-labelledby={`${hintId}-title`}>
      <div
        className={`dropzone${dragging ? ' dropzone--active' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          // Ignore leave events fired when moving over child elements.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={handleDrop}
      >
        <svg className="dropzone__icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M12 18v-6M9 15l3-3 3 3" />
        </svg>
        <h2 id={`${hintId}-title`} className="dropzone__title">
          Przeciągnij plik PDF tutaj
        </h2>
        <p className="dropzone__or">lub</p>
        <button
          type="button"
          className="btn btn--primary"
          aria-describedby={hintId}
          autoFocus={autoFocus}
          onClick={() => inputRef.current?.click()}
        >
          Wybierz plik z dysku
        </button>
        <p id={hintId} className="dropzone__hint">
          Tylko pliki PDF, maks. 10&nbsp;MB. Skany (do 4 stron) odczytamy przez OCR
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="visually-hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onFile(file);
          }}
        />
      </div>
      <p className="notice" role="note">
        <strong>Prywatność:</strong> tekst z pliku (oraz obrazy stron bez tekstu) jest odczytywany w
        przeglądarce i wysyłany przez nasz serwer do modelu AI Google Gemini (darmowy plan — Google
        może wykorzystywać przesłane dane do ulepszania usług). Serwer nie zapisuje dokumentów;
        wyniki zapisują się tylko w historii tej przeglądarki i możesz je wyczyścić. Nie wgrywaj
        plików z danymi poufnymi ani osobowymi.
      </p>
    </section>
  );
}
