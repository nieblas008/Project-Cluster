import { defineConfig } from "@playwright/test";

/** LiveKit reports to this port who joins each call, and the office throws out whoever does not belong. */
const PORT = 2567;

/**
 * Runs the production build in real browsers, against a real Postgres and a real LiveKit (see docs/development.md).
 * Each browser has a fake microphone that beeps and a fake camera, so audio and video really travel.
 */
export default defineConfig({
  testDir: ".",
  timeout: 60_000,
  expect: { timeout: 10_000, toPass: { timeout: 15_000 } },
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS ?? 2),
  retries: 0,
  reporter: [["list"]],
  outputDir: "../test-results",
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1360, height: 820 },
    locale: "es-MX",
    screenshot: "only-on-failure",
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        "--autoplay-policy=no-user-gesture-required",
        ...(process.env.CHROMIUM_PATH ? ["--no-sandbox", "--headless"] : []),
      ],
    },
  },
  webServer: {
    command: "node ../apps/server/dist/index.js",
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    env: {
      NODE_ENV: "test",
      PORT: String(PORT),
      APP_URL: `http://localhost:${PORT}`,
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://cluster:cluster@localhost:5432/cluster_e2e",
      AUTH_SECRET: "only-for-tests-only-for-tests-only-for-tests",
      LIVEKIT_URL: process.env.LIVEKIT_URL ?? "ws://localhost:7880",
      LIVEKIT_API_KEY: "devkey",
      LIVEKIT_API_SECRET: "secret",
      OPEN_SIGNUP: "true",
      // Each person comes from an address of their own, so the limits per address do not mix them up.
      TRUST_PROXY: "1",
    },
  },
});
