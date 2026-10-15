import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5317, strictPort: true },
  // Сканировать зависимости только от index.html: страницы в public/ (эталон 3D-арта) тянут three с CDN, и скан падал.
  optimizeDeps: { entries: ['index.html'] },
  // Игра локальная, один бандл с React и Recharts — нормально.
  build: { chunkSizeWarningLimit: 1500 },
  // Тесты баланса гоняют по 5-9 партий ботов в одном тесте: при нагруженной машине 5 секунд по умолчанию не хватает.
  test: { environment: 'node', include: ['src/**/*.test.ts'], testTimeout: 30_000 },
});
