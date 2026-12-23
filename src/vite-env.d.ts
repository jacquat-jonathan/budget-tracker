/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  readonly VITE_BASE_PATH?: string
  /** The commit a deploy builds from (src/lib/app-version.ts). */
  readonly VITE_COMMIT?: string
  /** The version it will be tagged with, vX.Y.Z. */
  readonly VITE_VERSION?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
