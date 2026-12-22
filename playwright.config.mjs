import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60000,
  use: { baseURL: "http://localhost:8799", viewport: { width: 1400, height: 900 } },
  webServer: {
    command: "node tests/harness/serve.mjs --plan tests/fixtures/plan.json --states tests/fixtures/states.json --ws tests/fixtures/ws.json --assets tests/fixtures/assets --port 8799",
    url: "http://localhost:8799/", reuseExistingServer: false,
  },
});
