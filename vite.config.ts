import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  root: 'src/client',
  build: { outDir: '../../dist/client', emptyOutDir: true, assetsInlineLimit: 0 }, // no data: URLs, so the CSP can stay 'self'-only
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
});
