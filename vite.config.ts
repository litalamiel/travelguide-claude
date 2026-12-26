import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `--mode single` bundles everything into one index.html (used for the shareable demo).
// The Supabase address is already in Vercel for the server, so the app takes it from there. Only the public key is added for accounts.
const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/(rest\/v1)?\/*$/i, '');

export default defineConfig(({ mode }) => ({
  define: supabaseUrl ? { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl) } : {},
  base: process.env.BASE_PATH ?? '/',
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
}));
