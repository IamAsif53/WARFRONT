import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    globals: false,
    // Serial execution: the perf bench asserts a wall-clock budget, and parallel
    // workers starve it of CPU. It also keeps long fuzz tasks from stalling the
    // worker heartbeat.
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
    fileParallelism: false,
    testTimeout: 60_000,
  },
});
