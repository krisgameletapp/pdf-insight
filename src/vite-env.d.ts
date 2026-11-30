/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the backend proxy (Cloudflare Worker), e.g. https://pdf-insight-api.example.workers.dev */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
