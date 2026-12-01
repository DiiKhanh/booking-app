// Start Next with NEXT_PUBLIC_API_URL=http://localhost:18084/api/v1 on port 3014,
// then run npm run test:lists. Use matching LIST_TEST_* values to override ports.
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { startFixtureApi } from "./management-list-api.mjs";

const webOrigin = process.env.LIST_TEST_WEB_ORIGIN ?? "http://localhost:3014";
const apiPort = Number(process.env.LIST_TEST_API_PORT ?? 18084);
const modes = process.argv.slice(2);
const server = await startFixtureApi(apiPort, webOrigin);

try {
  const script = await readFile(new URL("./management-lists.browser.mjs", import.meta.url), "utf8");
  const browser = spawn("chrome-devtools-axi", ["run"], {
    env: {
      ...process.env,
      CHROME_DEVTOOLS_AXI_SESSION: process.env.CHROME_DEVTOOLS_AXI_SESSION ?? "booking-management-lists",
    },
    stdio: ["pipe", "inherit", "inherit"],
  });
  process.exitCode = await new Promise((resolve, reject) => {
    browser.on("error", reject);
    browser.on("exit", (code) => resolve(code ?? 1));
    browser.stdin.end(
      `const webOrigin = ${JSON.stringify(webOrigin)};\n` +
      `const modes = ${JSON.stringify(modes.length ? modes : ["populated", "missing", "empty", "failed"])};\n` +
      script,
    );
  });
} finally {
  server.close();
}
