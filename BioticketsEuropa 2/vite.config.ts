import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname || '.', '.'),
    },
  },
  // Rutas absolutas: la web se sirve desde la raíz del dominio y las URLs de /assets funcionan también en rutas profundas.
  base: '/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    // En desarrollo, /api se redirige al servidor Node (npm run dev:api). No cambies el Host (sin changeOrigin): el servidor lo usa para validar el origen.
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
});
