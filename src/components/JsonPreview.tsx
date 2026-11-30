import { useState } from 'react';

interface Props {
  data: unknown;
}

/** Plain-text JSON preview. Rendered as text nodes only — no innerHTML anywhere. */
export function JsonPreview({ data }: Props) {
  const json = JSON.stringify(data, null, 2);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="panel json">
      <div className="json__bar">
        <span className="muted">application/json</span>
        <button type="button" className="btn btn--small" onClick={copy}>
          {copied ? 'Skopiowano' : 'Kopiuj'}
        </button>
        <span className="visually-hidden" aria-live="polite">
          {copied ? 'Skopiowano JSON do schowka' : ''}
        </span>
      </div>
      <pre className="json__code" tabIndex={0} aria-label="Podgląd JSON">
        <code>{json}</code>
      </pre>
    </div>
  );
}
