import assert from "node:assert/strict";
import { ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

const PAPERLESS_URL = "http://127.0.0.1:9";

function startServer(port: number, env: Record<string, string> = {}): ChildProcess {
  return spawn(
    process.execPath,
    ["--require", "ts-node/register/transpile-only", join(__dirname, "index.ts"), "--http", "--port", String(port)],
    { env: { ...process.env, PAPERLESS_URL, ...env }, stdio: ["ignore", "pipe", "pipe"] }
  );
}

async function getFreePort(): Promise<number> {
  const probe = createServer().listen(0);
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, "close");
  return port;
}

describe("HTTP server process", { timeout: 30_000 }, () => {
  let port: number;
  let server: ChildProcess;

  before(async () => {
    port = await getFreePort();
    server = startServer(port);
    await Promise.race([
      once(server.stdout!, "data"),
      once(server, "exit").then(([code]) => {
        throw new Error(`server exited with code ${code} before listening`);
      }),
    ]);
  });

  after(() => {
    server.kill();
  });

  const post = (body: string, headers: Record<string, string> = {}) =>
    fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...headers,
      },
      body,
    });

  test("accepts request bodies far above the 100kb express default", async () => {
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: { _meta: { padding: "x".repeat(5_000_000) } },
    });
    const response = await post(body, { Authorization: "Bearer t" });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /list_documents/);
  });

  test("rejects a request without a token before parsing its body", async () => {
    const response = await post("not json");
    assert.equal(response.status, 401);
  });

  test("exits non-zero without claiming to listen when the port is taken", async () => {
    const second = startServer(port);
    let stdout = "";
    second.stdout!.on("data", (chunk) => (stdout += chunk));
    const [code] = await once(second, "close");
    assert.equal(code, 1);
    assert.doesNotMatch(stdout, /listening/);
  });

  test("exits non-zero when startup validation fails", async () => {
    const [code] = await once(startServer(0, { PAPERLESS_ALLOW_TOOLS: "nope" }), "close");
    assert.equal(code, 1);
  });
});
