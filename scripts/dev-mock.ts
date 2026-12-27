import { spawn } from "node:child_process";
import { startMock } from "./mock-anthropic";

startMock(4010);
// The badge in the corner keeps canned answers from being mistaken for real ones.
spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: {
    ...process.env,
    ANTHROPIC_BASE_URL: "http://127.0.0.1:4010",
    ANTHROPIC_API_KEY: "mock-key",
    NEXT_PUBLIC_MOCK_AI: "1",
    RATE_LIMIT_MAX: "1000",
  },
}).on("exit", (code) => process.exit(code ?? 0));
