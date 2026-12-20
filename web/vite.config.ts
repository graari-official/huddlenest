import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwind()],
  // Optional modules live in ../modules/<name>/web and have no node_modules of their own: these always resolve
  // to this app's copies (one React), and the dev server may read files there.
  resolve: { dedupe: ['react', 'react-dom', '@tanstack/react-query', 'lucide-react'] },
  server: {
    fs: { allow: ['..'] },
    proxy: { '/api': 'http://localhost:3000', '/ics': 'http://localhost:3000' },
  },
  build: { target: 'es2022' },
});
