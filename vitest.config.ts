// Vitest config: unit tests are fast and pure; integration tests need Postgres + Docker
// and run sequentially with long timeouts because they start real containers.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
