import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      css: false,
      // The 2-vCPU CI container is far slower than a laptop; big forms need the headroom.
      testTimeout: 15000,
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/**/*.d.ts', 'src/main.tsx'],
        // lcov goes to Codecov; the thresholds sit just under today's numbers so coverage cannot slip.
        reporter: ['text-summary', 'lcov', 'html'],
        thresholds: { lines: 98, statements: 98, functions: 95, branches: 93 },
      },
    },
  }),
);
