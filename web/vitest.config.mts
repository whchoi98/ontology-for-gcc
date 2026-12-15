import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Next.js owns tsconfig's `jsx: "preserve"`, which would leave JSX in the
// output; the tests pin the automatic React runtime. `@/` mirrors tsconfig
// `paths`. A test that needs a DOM asks for it in its first line
// (`// @vitest-environment jsdom`).
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': path.dirname(fileURLToPath(import.meta.url)) } },
  test: {
    environment: 'node',
    include: ['__tests__/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
});
