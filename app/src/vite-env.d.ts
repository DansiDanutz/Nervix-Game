/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Table app opened from a casino seat; defaults to https://dangg.live. */
  readonly VITE_TABLE_APP_URL?: string;
  readonly VITE_WS_URL?: string;
  readonly VITE_API_TARGET?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
