import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../server";
import { parseToolAllowlist } from "./allowlist";

const options = {
  baseUrl: "http://paperless.test",
  token: "t",
  version: "0.0.0",
  publicUrl: "http://paperless.test",
};

async function listToolNames(): Promise<string[]> {
  const server = createMcpServer(options);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "1" });
  await Promise.all([server.connect(b), client.connect(a)]);
  try {
    return (await client.listTools()).tools.map((tool) => tool.name);
  } finally {
    await client.close();
  }
}

afterEach(() => {
  delete process.env.PAPERLESS_ALLOW_TOOLS;
});

test("parseToolAllowlist trims, drops blanks, and treats empty as unset", () => {
  assert.deepEqual([...parseToolAllowlist(" a, b ,,c")!], ["a", "b", "c"]);
  assert.equal(parseToolAllowlist(""), undefined);
  assert.equal(parseToolAllowlist(undefined), undefined);
});

test("unset allowlist exposes every tool", async () => {
  const names = await listToolNames();
  assert.ok(names.includes("delete_tag"));
  assert.ok(names.length > 40);
});

test("allowlist exposes only the named tools", async () => {
  process.env.PAPERLESS_ALLOW_TOOLS = "get_document_content, list_documents";
  assert.deepEqual((await listToolNames()).sort(), [
    "get_document_content",
    "list_documents",
  ]);
});

test("unknown tool name fails server creation", () => {
  process.env.PAPERLESS_ALLOW_TOOLS = "list_documents,list_documnts";
  assert.throws(() => createMcpServer(options), /unknown tools: list_documnts/);
});
