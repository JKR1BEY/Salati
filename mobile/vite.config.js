import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mobileDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(mobileDir, '..');

export default defineConfig({
  // جذر التطبيق هو mobile/ حتى يُخرَج index.html مباشرة داخل dist/ كما يتوقع Capacitor.
  // الاستيراد من ../src و../assets يعمل دون نسخ الملفات أو تكرارها.
  root: mobileDir,
  base: './',
  publicDir: false,
  server: {
    host: true,
    fs: {
      allow: [projectRoot]
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: path.join(mobileDir, 'index.html')
    }
  },
  optimizeDeps: {
    include: ['adhan']
  }
});
