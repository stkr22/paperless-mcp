import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PaperlessAPI } from "../api/PaperlessAPI";
import { registerDocumentTools } from "./documents";

async function readContent(
  content: string | null,
  args: Record<string, unknown>
): Promise<string> {
  const api = {
    getDocument: async (id: number) => ({ id, title: "Manual", content }),
  } as unknown as PaperlessAPI;
  const server = new McpServer({ name: "t", version: "1.0.0" });
  registerDocumentTools(server, api);
  const client = new Client({ name: "c", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const result = (await client.callTool({
      name: "get_document_content",
      arguments: { id: 7, ...args },
    })) as { isError?: boolean; content: Array<{ type: string; text: string }> };
    assert.ok(!result.isError, result.content[0].text);
    return result.content[0].text;
  } finally {
    await client.close();
    await server.close();
  }
}

const lines = (n: number) =>
  Array.from({ length: n }, (_, i) => `line ${i} filler text`).join("\n");

describe("get_document_content", () => {
  test("without query returns the default slice as plain text with a header", async () => {
    const content = lines(5000);
    const text = await readContent(content, {});
    const [header, , ...rest] = text.split("\n");
    assert.match(header, /Document 7 "Manual"/);
    assert.match(header, new RegExp(`total length ${content.length} chars`));
    assert.match(header, /showing chars 0-20000/);
    assert.match(header, /next offset 20000/);
    assert.equal(rest.join("\n"), content.slice(0, 20000));
    assert.ok(!text.includes("\\n"));
  });

  test("pages with offset until end of document", async () => {
    const content = "a".repeat(50);
    const text = await readContent(content, { offset: 40, limit: 100 });
    assert.match(text.split("\n")[0], /showing chars 40-50/);
    assert.match(text.split("\n")[0], /end of document/);
    assert.ok(text.endsWith("\n\n" + "a".repeat(10)));
  });

  test("offset past the end says so and returns no text", async () => {
    const text = await readContent("short", { offset: 99 });
    assert.match(text, /offset 99 is past the end/);
    assert.match(text, /total length 5 chars/);
    assert.ok(!text.includes("\n"));
  });

  test("limit above the cap is clamped and stays under 45000 characters", async () => {
    const content = "x".repeat(200000);
    const text = await readContent(content, { limit: 150000 });
    assert.match(text.split("\n")[0], /showing chars 0-40000 \(limit capped at 40000\)/);
    assert.ok(text.length < 45000);
  });

  test("works on text without any newlines", async () => {
    const content = "word ".repeat(10000);
    const text = await readContent(content, { offset: 100, limit: 10 });
    assert.ok(text.endsWith("\n\n" + content.slice(100, 110)));
  });

  test("query returns labeled passages around matches", async () => {
    const content = "a".repeat(3000) + " NEEDLE " + "b".repeat(3000);
    const text = await readContent(content, { query: "needle", context_chars: 10 });
    assert.match(text.split("\n")[0], /1 matches, showing 1 in 1 passages/);
    assert.match(text, /--- passage 1 \| chars 2991-3017 \| match at 3001 ---/);
    assert.ok(text.includes("aaaaaaaaa NEEDLE bbbbbbbbb"));
  });

  test("query folds accents, case and whitespace runs", async () => {
    const content = "Rechnung für\n\n  Café   Müller";
    const text = await readContent(content, { query: "cafe muller" });
    assert.match(text, /1 matches/);
    assert.ok(text.includes("Café   Müller"));
    const accented = await readContent(content, { query: "FUR cafe" });
    assert.match(accented, /1 matches/);
  });

  test("overlapping windows are merged into one passage", async () => {
    const content = "x".repeat(100) + "hit" + "y".repeat(20) + "hit" + "z".repeat(100);
    const text = await readContent(content, { query: "hit", context_chars: 50 });
    assert.match(text.split("\n")[0], /2 matches, showing 2 in 1 passages/);
    assert.match(text, /matches at 100, 123/);
    assert.equal(text.split("--- passage").length, 2);
  });

  test("max_matches limits shown passages and reports the total", async () => {
    const content = Array.from({ length: 30 }, () => "hit" + "-".repeat(500)).join("");
    const text = await readContent(content, {
      query: "hit",
      context_chars: 5,
      max_matches: 3,
    });
    assert.match(text.split("\n")[0], /30 matches, showing 3 in 3 passages/);
  });

  test("offset with query continues from the next match", async () => {
    const content = Array.from({ length: 30 }, () => "hit" + "-".repeat(500)).join("");
    const args = { query: "hit", context_chars: 5, max_matches: 20 };
    const first = await readContent(content, args);
    const next = /offset (\d+) to continue/.exec(first.split("\n")[0]);
    assert.equal(Number(next?.[1]), 20 * 503);

    const second = await readContent(content, { ...args, offset: Number(next![1]) });
    assert.match(second.split("\n")[0], /30 matches, showing 10 in 10 passages from offset 10060/);
    assert.ok(!second.split("\n")[0].includes("to continue"));
    assert.match(second, /match at 10060 ---/);
  });

  test("query with an offset past the last match says so", async () => {
    const text = await readContent("hit" + "-".repeat(50), { query: "hit", offset: 10 });
    assert.match(text, /1 matches, none at or after offset 10/);
  });

  test("zero matches states so explicitly with the total length", async () => {
    const text = await readContent("nothing relevant", { query: "invoice" });
    assert.match(text, /0 matches/);
    assert.match(text, /total length 16 chars/);
    assert.match(text, /does not occur/);
  });

  test("many large passages stay under 45000 characters", async () => {
    const content = Array.from({ length: 200 }, () => "hit" + "-".repeat(5000)).join("");
    const text = await readContent(content, {
      query: "hit",
      context_chars: 4000,
      max_matches: 50,
    });
    assert.ok(text.length < 45000, String(text.length));
  });

  test("null content is reported as empty", async () => {
    const text = await readContent(null, {});
    assert.match(text, /no OCR text/);
  });
});
