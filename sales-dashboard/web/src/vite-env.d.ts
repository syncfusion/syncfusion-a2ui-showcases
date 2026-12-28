/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Syncfusion Essential Studio license key, from the project's .env. Optional: without it the trial banner shows. */
  readonly SYNCFUSION_LICENSE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
